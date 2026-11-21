const assert = require("node:assert/strict")
const fs = require("node:fs/promises")
const os = require("node:os")
const path = require("node:path")
const { execFile } = require("node:child_process")
const { promisify } = require("node:util")
const test = require("node:test")
const zlib = require("node:zlib")
const { Zip, zipSync, unzipSync, strToU8 } = require("fflate")
const yauzl = require("yauzl")
const { ProjectDocuments } = require("./project-documents.cjs")

const sourcePath = "sources/配合物.log"
const sourceBytes = Buffer.from(Array.from({ length: 4000 }, (_, index) => (
  `Gaussian output step ${index % 173}: Ni C H P energy ${index % 47}.0123456789\n`
)).join(""))

function projectContent(files = [{ id: "source", name: "配合物.log", storedPath: sourcePath }], label = "Study") {
  return JSON.stringify({
    schemaVersion: 2,
    packageKind: "rxncanvas-project",
    project: { id: "study", label },
    files: files.map((file) => ({ kind: "Gaussian", status: "parsed", parse: { parsed: true }, ...file })),
    canvases: [{ id: "canvas-1", label: "Path", nodes: [], edges: [], barriers: [], annotations: [],
      viewport: { x: 0, y: 0, zoom: 1 }, selectedNodeIds: [], selectedEdgeIds: [], selectedBarrierIds: [] }],
    activeCanvasId: "canvas-1",
  })
}

function projectZip(content = projectContent(), sources = { [sourcePath]: sourceBytes }, level = 1) {
  return Buffer.from(zipSync({ ".rxncanvas/project.json": strToU8(content), ...sources }, { level }))
}

async function setup(t, bytes = projectZip()) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-archive-reuse-"))
  const documents = new ProjectDocuments(path.join(root, "session"))
  const filePath = path.join(root, "study.rxncanvas")
  await fs.writeFile(filePath, bytes)
  t.after(async () => {
    await documents.dispose()
    await fs.rm(root, { recursive: true, force: true })
  })
  return { root, documents, filePath }
}

async function compressedEntry(filePath, name) {
  const zip = await yauzl.openPromise(filePath, { autoClose: true })
  for await (const entry of zip.eachEntry()) {
    if (entry.fileName !== name) continue
    const chunks = []
    for await (const chunk of await zip.openReadStreamPromise(entry, { decodeFileData: false })) chunks.push(chunk)
    return Buffer.concat(chunks)
  }
  throw new Error(`Missing archive entry: ${name}`)
}

async function decodedArchive(filePath) {
  return unzipSync(await fs.readFile(filePath))
}

async function archiveWithReplacedStoredSource(filePath, replacement) {
  const chunks = []
  const output = new Zip((error, chunk) => {
    if (error) throw error
    chunks.push(Buffer.from(chunk))
  })
  const zip = await yauzl.openPromise(filePath)
  for await (const entry of zip.eachEntry()) {
    const input = { filename: entry.fileName, compression: entry.compressionMethod,
      size: entry.uncompressedSize, crc: entry.crc32, mtime: entry.getLastModDate() }
    output.add(input)
    if (entry.fileName === sourcePath) {
      assert.equal(entry.compressionMethod, 0)
      assert.equal(replacement.length, entry.uncompressedSize)
      input.crc = zlib.crc32(replacement)
      input.ondata(null, replacement, true)
    } else {
      for await (const chunk of await zip.openReadStreamPromise(entry, { decodeFileData: false })) input.ondata(null, chunk, false)
      input.ondata(null, new Uint8Array(0), true)
    }
  }
  output.end()
  return Buffer.concat(chunks)
}

test("ordinary save and Save As reuse unchanged source compression and remain browser-readable", async (t) => {
  const { root, documents, filePath } = await setup(t)
  const originalCompressed = await compressedEntry(filePath, sourcePath)
  assert.notDeepEqual(originalCompressed, zlib.deflateRawSync(sourceBytes, { level: 6 }), "The fixture must distinguish reuse from recompression")
  const opened = await documents.open(filePath)
  const edited = JSON.parse(opened.content)
  edited.project.label = "Edited 配合物"
  await documents.save(JSON.stringify(edited))
  assert.equal((await compressedEntry(filePath, sourcePath)).equals(originalCompressed), true, "Ordinary save must reuse the compressed source payload")

  const copyPath = path.join(root, "copy.rxncanvas")
  await documents.save(JSON.stringify(edited), copyPath)
  assert.equal((await compressedEntry(copyPath, sourcePath)).equals(originalCompressed), true, "Save As must reuse the compressed source payload")
  const entries = await decodedArchive(copyPath)
  assert.deepEqual(Buffer.from(entries[sourcePath]), sourceBytes)
  assert.equal(JSON.parse(Buffer.from(entries[".rxncanvas/project.json"]).toString()).project.label, "Edited 配合物")
})

test("same-size source edits invalidate compressed data even when modification time is restored", async (t) => {
  const { documents, filePath } = await setup(t)
  const opened = await documents.open(filePath)
  const storedPath = path.join(opened.projectDirectory, sourcePath)
  const stats = await fs.stat(storedPath)
  const changed = Buffer.from(sourceBytes)
  changed.fill(88, 0, 50)
  await fs.writeFile(storedPath, changed)
  await fs.utimes(storedPath, stats.atime, stats.mtime)
  await documents.save(opened.content)
  assert.deepEqual(Buffer.from((await decodedArchive(filePath))[sourcePath]), changed)
  const reader = new ProjectDocuments(path.join(path.dirname(filePath), "reader"))
  t.after(() => reader.dispose())
  const reopened = await reader.open(filePath)
  assert.deepEqual(await fs.readFile(path.join(reopened.projectDirectory, sourcePath)), changed)
})

test("saving after source additions and removals emits only the current originals", async (t) => {
  const { documents, filePath } = await setup(t)
  const opened = await documents.open(filePath)
  const addedPath = "sources/added.xyz"
  const addedBytes = Buffer.from("1\nnew geometry\nNi 0.0 0.0 0.0\n")
  await fs.writeFile(path.join(opened.projectDirectory, addedPath), addedBytes)
  const content = projectContent([{ id: "added", name: "added.xyz", storedPath: addedPath }])
  await documents.save(content)
  const entries = await decodedArchive(filePath)
  assert.equal(entries[sourcePath], undefined)
  assert.deepEqual(Buffer.from(entries[addedPath]), addedBytes)
  assert.equal(JSON.parse(Buffer.from(entries[".rxncanvas/project.json"]).toString()).files[0].storedPath, addedPath)
})

test("external archive replacement or corruption cannot replace the editing session's source bytes", async (t) => {
  for (const replacement of ["valid replacement", "corrupt archive"]) {
    await t.test(replacement, async (t) => {
      const { root, documents, filePath } = await setup(t)
      const opened = await documents.open(filePath)
      const externalPath = path.join(root, "external.rxncanvas")
      const replacementBytes = replacement === "valid replacement"
        ? projectZip(projectContent(undefined, "External"), { [sourcePath]: Buffer.from("external replacement") })
        : Buffer.from("This file is no longer a ZIP archive")
      await fs.writeFile(externalPath, replacementBytes)
      await fs.rename(externalPath, filePath)
      await documents.save(opened.content)
      const entries = await decodedArchive(filePath)
      assert.deepEqual(Buffer.from(entries[sourcePath]), sourceBytes)
      assert.equal(JSON.parse(Buffer.from(entries[".rxncanvas/project.json"]).toString()).project.label, "Study")
    })
  }
})

test("failed Save As preserves the original archive and reuse state for the next save", async (t) => {
  const { root, documents, filePath } = await setup(t)
  const originalBytes = await fs.readFile(filePath)
  const originalCompressed = await compressedEntry(filePath, sourcePath)
  const opened = await documents.open(filePath)
  const blockedPath = path.join(root, "directory.rxncanvas")
  await fs.mkdir(blockedPath)
  await assert.rejects(documents.save(opened.content, blockedPath))
  assert.deepEqual(await fs.readFile(filePath), originalBytes)
  assert.equal(documents.get("study").filePath, filePath)
  await documents.save(opened.content)
  assert.equal((await compressedEntry(filePath, sourcePath)).equals(originalCompressed), true, "A failed Save As must retain the usable source payload")
  assert.deepEqual(Buffer.from((await decodedArchive(filePath))[sourcePath]), sourceBytes)
  assert.equal((await fs.readdir(root)).some((name) => name.includes(".rxncanvas-write-")), false)
})

test("a source changed during compressed reuse aborts atomic replacement and can be saved on retry", async (t) => {
  const { root, documents, filePath } = await setup(t)
  const opened = await documents.open(filePath)
  const originalArchive = await fs.readFile(filePath)
  const changed = Buffer.from(sourceBytes)
  changed.fill(89, 0, 50)
  const originalOpenReadStream = yauzl.ZipFile.prototype.openReadStreamPromise
  let mutated = false
  yauzl.ZipFile.prototype.openReadStreamPromise = async function (entry, options) {
    const stream = await originalOpenReadStream.call(this, entry, options)
    if (!mutated && entry.fileName === sourcePath && options?.decodeFileData === false) {
      mutated = true
      await fs.writeFile(path.join(opened.projectDirectory, sourcePath), changed)
    }
    return stream
  }
  try {
    await assert.rejects(documents.save(opened.content), /changed while saving/i)
  } finally {
    yauzl.ZipFile.prototype.openReadStreamPromise = originalOpenReadStream
  }
  assert.equal(mutated, true, "The source edit must occur after compressed reuse starts")
  assert.deepEqual(await fs.readFile(filePath), originalArchive)
  assert.equal((await fs.readdir(root)).some((name) => name.includes(".rxncanvas-write-")), false)
  await documents.save(opened.content)
  assert.deepEqual(Buffer.from((await decodedArchive(filePath))[sourcePath]), changed)
})

test("replacement immediately after archive commit cannot bind external bytes as the session cache", async (t) => {
  for (const mode of ["atomic replacement", "in-place rewrite preserving timestamp"]) {
    await t.test(mode, { skip: mode.startsWith("in-place") && process.platform === "win32" }, async (t) => {
      const { root, documents, filePath } = await setup(t, projectZip(projectContent(), { [sourcePath]: sourceBytes }, 0))
      const opened = await documents.open(filePath)
      const externalSource = Buffer.from(sourceBytes)
      externalSource.fill(90, 0, 50)
      const externalPath = path.join(root, "external.rxncanvas")
      await fs.writeFile(externalPath, projectZip(projectContent(), { [sourcePath]: externalSource }, 0))
      const originalRename = fs.rename
      let replaced = false
      fs.rename = async function (source, target) {
        const result = await originalRename.call(this, source, target)
        if (!replaced && target === filePath && path.basename(source).includes(".rxncanvas-write-")) {
          replaced = true
          if (mode === "atomic replacement") {
            await originalRename(externalPath, filePath)
          } else {
            const before = await fs.stat(filePath, { bigint: true })
            const rewritten = await archiveWithReplacedStoredSource(filePath, externalSource)
            assert.equal(BigInt(rewritten.length), before.size)
            const reference = path.join(root, "timestamp-reference")
            await promisify(execFile)("touch", ["-r", filePath, reference])
            await fs.writeFile(filePath, rewritten)
            await promisify(execFile)("touch", ["-r", reference, filePath])
            const after = await fs.stat(filePath, { bigint: true })
            assert.equal(after.ino, before.ino)
            assert.equal(after.size, before.size)
            assert.equal(after.mtimeNs, before.mtimeNs)
          }
        }
        return result
      }
      try {
        await documents.save(opened.content)
      } finally {
        fs.rename = originalRename
      }
      assert.equal(replaced, true, "The external replacement must occur immediately after the document commit")
      await documents.save(opened.content)
      assert.equal(Buffer.from((await decodedArchive(filePath))[sourcePath]).equals(sourceBytes), true, "The next save must use the session source instead of external replacement bytes")
      const reader = new ProjectDocuments(path.join(root, "reader"))
      t.after(() => reader.dispose())
      const reopened = await reader.open(filePath)
      assert.equal((await fs.readFile(path.join(reopened.projectDirectory, sourcePath))).equals(sourceBytes), true)
    })
  }
})

test("opening a source with a damaged CRC rejects the archive and cleans the editing workspace", async (t) => {
  const bytes = projectZip(projectContent(), { [sourcePath]: sourceBytes }, 0)
  const payloadOffset = bytes.indexOf(sourceBytes)
  assert.ok(payloadOffset > 0)
  bytes[payloadOffset] ^= 1
  const { documents, filePath } = await setup(t, bytes)
  await assert.rejects(documents.open(filePath), /CRC|checksum|corrupt/i)
  assert.equal(documents.sessions.size, 0)
  assert.deepEqual(await fs.readdir(documents.root), [])
})
