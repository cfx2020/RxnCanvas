const assert = require("node:assert/strict")
const fs = require("node:fs/promises")
const os = require("node:os")
const path = require("node:path")
const test = require("node:test")
const { zipSync, strToU8 } = require("fflate")
const { ProjectDocuments } = require("./project-documents.cjs")
const { connect } = require("./sqlite-driver.cjs")
const { convertProject } = require("../scripts/convert-project-sqlite.cjs")
const { project, initialChanges } = require("./test-fixtures/project.cjs")

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-format-"))
  const documents = new ProjectDocuments(path.join(root, "sessions"))
  t.after(async () => { await documents.dispose(); await fs.rm(root, { recursive: true, force: true }) })
  return { root, documents }
}

test("offline conversion preserves original bytes; product open accepts SQLite only", async t => {
  const { root, documents } = await fixture(t)
  const state = { ...project(), files: [{ id: "raw", name: "raw.log", kind: "Gaussian", size: 5, status: "ready", storedPath: "sources/raw.log" }] }
  const raw = new Uint8Array([0, 255, 13, 10, 65])
  const input = path.join(root, "zip.rxncanvas"), output = path.join(root, "sqlite.rxncanvas")
  const bytes = zipSync({ ".rxncanvas/project.json": strToU8(JSON.stringify(state)), "sources/raw.log": raw })
  await fs.writeFile(input, bytes)
  await assert.rejects(documents.open(input))
  await convertProject(input, output)
  assert.deepEqual(await fs.readFile(input), Buffer.from(bytes))
  const opened = await documents.open(output)
  const source = opened.overview.sources[0]
  const copy = await documents.request(opened.projectId, "materialize", { sourceId: source.id, sha256: source.sha256 })
  assert.deepEqual(await fs.readFile(copy.filePath), Buffer.from(raw))
  await assert.rejects(convertProject(input, input), /never overwritten/)
  await assert.rejects(convertProject(input, output), /already exists/)
})

test("conversion rejects missing originals, unsafe paths, symlinks and corrupted entries without output", async t => {
  const { root } = await fixture(t)
  const state = { ...project(), files: [{ id: "raw", name: "raw.log", kind: "Gaussian", size: 1, status: "ready", storedPath: "sources/raw.log" }] }
  const cases = [
    { ".rxncanvas/project.json": strToU8(JSON.stringify(state)) },
    { ".rxncanvas/project.json": strToU8(JSON.stringify({ ...state, files: [] })), "../escape": strToU8("bad") },
    { ".rxncanvas/project.json": strToU8(JSON.stringify(state)), "sources/raw.log": [strToU8("elsewhere"), { os: 3, attrs: 0o120777 << 16 }] },
    { ".rxncanvas/project.json": strToU8(JSON.stringify(state)), "sources/raw.log": strToU8("x"), "SOURCES/RAW.LOG": strToU8("y") },
  ]
  for (const [index, entries] of cases.entries()) {
    const input = path.join(root, "bad-" + index), output = path.join(root, "out-" + index + ".rxncanvas")
    await fs.writeFile(input, zipSync(entries))
    await assert.rejects(convertProject(input, output))
    await assert.rejects(fs.stat(output), { code: "ENOENT" })
  }
})

test("unknown database schemas and incomplete sidecar documents are rejected unchanged", async t => {
  const { root, documents } = await fixture(t)
  await documents.create("study", initialChanges())
  const saved = await documents.save("study", { tables: {}, sources: [], images: [] }, 0, path.join(root, "project.rxncanvas"))
  await documents.forget("study")
  const db = connect(saved.filePath)
  db.exec("CREATE TABLE unexpected (payload TEXT)")
  db.close()
  const before = await fs.readFile(saved.filePath)
  await assert.rejects(documents.open(saved.filePath), /not a supported/)
  assert.deepEqual(await fs.readFile(saved.filePath), before)
  await fs.writeFile(saved.filePath + "-journal", "unfinished")
  await assert.rejects(documents.open(saved.filePath), { code: "document_needs_recovery" })
  assert.equal(documents.sessions.size, 0)
  assert.deepEqual(await fs.readdir(documents.root), [])
})
