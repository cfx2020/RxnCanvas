const fs = require("node:fs/promises")
const path = require("node:path")
const os = require("node:os")
const { crc32 } = require("node:zlib")
const yauzl = require("yauzl")
const { ProjectDatabase, hashBytes, validateSnapshot } = require("../electron/project-database.cjs")
const { publishDatabase, fileVersion } = require("../electron/project-publication.cjs")
const { graphRows, sourceRows, diffRows } = require("../shared/project-rows.mjs")

// Explicit offline conversion only. Product open never guesses between formats.
async function convertProject(input, output) {
  if (path.resolve(input) === path.resolve(output)) throw new Error("Choose a new output file; the ZIP original is never overwritten.")
  if (await fileVersion(output, { missing: true })) throw new Error("The output already exists.")
  const before = await fileVersion(input)
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-convert-"))
  let database, archive
  try {
    database = new ProjectDatabase(directory)
    archive = await yauzl.openPromise(input, { lazyEntries: true, autoClose: false, validateEntrySizes: true })
    const entries = new Map()
    const names = new Set()
    for await (const entry of archive.eachEntry()) {
      if (entries.size >= 20000 || entry.uncompressedSize > 512 * 1024 * 1024) throw new Error("The ZIP exceeds conversion limits.")
      const nameKey = entry.fileName.toLowerCase()
      const kind = (entry.externalFileAttributes >>> 16) & 0o170000
      if (/^[\\/]/.test(entry.fileName) || entry.fileName.includes("\\") || /[:\x00-\x1f]/.test(entry.fileName)
        || entry.fileName.split("/").some(part => part === ".." || part === ".")
        || names.has(nameKey) || !entry.canDecodeFileData() || (kind && kind !== 0o100000 && kind !== 0o040000)) throw new Error("Unsafe ZIP entry.")
      names.add(nameKey)
      entries.set(entry.fileName, entry)
    }
    const stateEntry = entries.get(".rxncanvas/project.json")
    if (!stateEntry || stateEntry.uncompressedSize > 64 * 1024 * 1024) throw new Error("The ZIP has no readable project state.")
    const project = JSON.parse(await readEntry(archive, stateEntry))
    if (!Array.isArray(project.canvases) || !Array.isArray(project.files)) throw new Error("Invalid project state.")
    const sources = []
    for (const [position, source] of project.files.entries()) {
      const entry = entries.get(source.storedPath)
      if (!entry || !source.storedPath.startsWith("sources/")) throw new Error(`Missing original ${source.name}`)
      const filePath = path.join(directory, "raw")
      await fs.writeFile(filePath, await readEntry(archive, entry), { mode: 0o600 })
      const staged = await database.stageBytes(filePath)
      if (source.checksum && source.checksum !== staged.checksum) throw new Error(`Original checksum mismatch: ${source.name}`)
      source.checksum = staged.checksum
      source.parseChecksum = staged.checksum
      source.size = staged.size
      const mapped = sourceRows(source, position)
      await database.stageRows(staged.token, mapped.rows)
      sources.push({ id: source.id, position, sha256: staged.checksum.slice(7) })
      await fs.rm(filePath)
    }
    const images = []
    for (const canvas of project.canvases) for (const annotation of [...(canvas.annotations ?? []), ...(canvas.comparisonAnnotations ?? [])]) {
      if (annotation.type !== "image") continue
      const match = /^data:(image\/(png|jpeg|webp|gif));base64,(.+)$/.exec(annotation.dataUrl)
      if (!match) throw new Error("Unsupported project image.")
      const bytes = Buffer.from(match[3], "base64")
      annotation.imageFile = `images/${hashBytes(bytes)}.${match[2]}`
      annotation.imageMediaType = match[1]
      images.push({ name: annotation.imageFile, bytes })
    }
    database.apply({ tables: diffRows(undefined, graphRows(project)), sources, images })
    const after = await fileVersion(input)
    if (before.sha256 !== after.sha256 || before.identity !== after.identity) throw new Error("The ZIP changed during conversion.")
    await publishDatabase(database.db, output, null, validateSnapshot)
    return { input, output, sources: sources.length, canvases: project.canvases.length, inputSha256: before.sha256, outputSha256: (await fileVersion(output)).sha256 }
  } finally {
    archive?.close()
    database?.close()
    await fs.rm(directory, { recursive: true, force: true })
  }
}

async function readEntry(archive, entry) {
  const stream = await archive.openReadStreamPromise(entry)
  let checksum = 0
  let length = 0
  const chunks = []
  for await (const chunk of stream) {
    length += chunk.length
    if (length > entry.uncompressedSize) throw new Error("Expanded ZIP entry exceeds its declared size.")
    checksum = crc32(chunk, checksum)
    chunks.push(chunk)
  }
  if (length !== entry.uncompressedSize || checksum !== entry.crc32) throw new Error("ZIP entry failed integrity verification.")
  return Buffer.concat(chunks)
}

if (require.main === module) {
  const [input, output] = process.argv.slice(2)
  if (!input || !output) throw new Error("Usage: node scripts/convert-project-sqlite.cjs input.rxncanvas output.rxncanvas")
  convertProject(input, output).then(result => process.stdout.write(JSON.stringify(result, null, 2) + "\n")).catch(error => { process.stderr.write(error.stack + "\n"); process.exitCode = 1 })
}
module.exports = { convertProject }
