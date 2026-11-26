const assert = require("node:assert/strict")
const fs = require("node:fs/promises")
const os = require("node:os")
const path = require("node:path")
const test = require("node:test")
const { ProjectDocuments } = require("./project-documents.cjs")
const { graphRows, diffRows } = require("../shared/project-rows.mjs")
const { hashBytes } = require("./project-database.cjs")
const { fileVersion } = require("./project-publication.cjs")
const { project, initialChanges, stageSource } = require("./test-fixtures/project.cjs")

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-documents-test-"))
  const documents = new ProjectDocuments(path.join(root, "session"))
  t.after(async () => { await documents.dispose(); await fs.rm(root, { recursive: true, force: true }) })
  const state = project()
  let rows = graphRows(state)
  let revision = 0
  const sources = []
  await documents.create("study", initialChanges(state))
  async function save(target, images = [], confirmedVersion) {
    const next = graphRows(state, rows)
    const result = await documents.save("study", { tables: diffRows(rows, next), sources, images }, revision, target, confirmedVersion)
    if (result.applied) { rows = next; revision = result.revision }
    return result
  }
  return { root, documents, state, sources, save }
}

test("ordinary save produces a portable document with exact original source bytes and images", async t => {
  const f = await setup(t)
  const raw = Buffer.from([0, 255, 10, 13, 97, 98, 99])
  const rawPath = path.join(f.root, "original.log")
  await fs.writeFile(rawPath, raw)
  const source = await stageSource(f.documents, "study", rawPath)
  f.sources.push({ id: source.id, sha256: source.checksum.slice(7), position: 0 })
  const image = Buffer.from([0, 1, 255])
  const imageName = "images/" + hashBytes(image) + ".png"
  f.state.canvases[0].annotations.push({ id: "image", type: "image", imageFile: imageName, imageMediaType: "image/png", position: { x: 0, y: 0 }, width: 40, height: 30 })
  const saved = await f.save(path.join(f.root, "portable.rxncanvas"), [{ name: imageName, bytes: image }])
  assert.equal(saved.error, undefined)
  await fs.rm(rawPath)
  await f.documents.forget("study")
  const opened = await f.documents.open(saved.filePath)
  assert.equal(opened.overview.sources[0].sha256, hashBytes(raw))
  const original = await f.documents.request(opened.projectId, "materialize", { sourceId: source.id, sha256: source.checksum.slice(7) })
  assert.deepEqual(await fs.readFile(original.filePath), raw)
  assert.deepEqual(Buffer.from(await f.documents.request(opened.projectId, "image", { name: imageName })), image)
  assert.equal((await fs.readFile(saved.filePath)).subarray(0, 16).toString(), "SQLite format 3\0")
  assert.deepEqual((await fs.readdir(f.root)).filter(name => /-(wal|shm|journal)$/.test(name)), [])
})

test("Save As switches destination only after publication; ordinary saves leave the original untouched", async t => {
  const f = await setup(t)
  const original = await f.save(path.join(f.root, "original.rxncanvas"))
  const before = await fs.readFile(original.filePath)
  f.state.project.label = "Copy"
  const copy = await f.save(path.join(f.root, "copy.rxncanvas"))
  f.state.project.label = "Copy edited"
  await f.save()
  assert.deepEqual(await fs.readFile(original.filePath), before)
  assert.equal(f.documents.get("study").filePath, copy.filePath)
  await f.documents.forget("study")
  assert.equal((await f.documents.open(copy.filePath)).overview.project.label, "Copy edited")
})

test("unchanged content remains saveable after metadata updates or an identical file replacement", async t => {
  const f = await setup(t)
  const saved = await f.save(path.join(f.root, "study.rxncanvas"))
  for (const change of ["permissions", "timestamps", "replacement"]) {
    const before = await fs.readFile(saved.filePath)
    if (change === "permissions") await fs.chmod(saved.filePath, 0o644)
    if (change === "timestamps") await fs.utimes(saved.filePath, new Date(1000), new Date(1000))
    if (change === "replacement") {
      const replacement = path.join(f.root, "identical.rxncanvas")
      await fs.writeFile(replacement, before)
      await fs.rename(replacement, saved.filePath)
    }
    assert.deepEqual(await fs.readFile(saved.filePath), before)
    f.state.project.label = change
    assert.equal((await f.save()).error, undefined, change)
  }
  await f.documents.forget("study")
  assert.equal((await f.documents.open(saved.filePath)).overview.project.label, "replacement")
})

test("different content with unchanged size and restored timestamp still refuses overwrite", async t => {
  const f = await setup(t)
  const saved = await f.save(path.join(f.root, "study.rxncanvas"))
  const stat = await fs.stat(saved.filePath)
  const external = await fs.readFile(saved.filePath)
  const labelAt = external.indexOf(Buffer.from("Study"))
  assert.ok(labelAt >= 0)
  external.write("Other", labelAt)
  await fs.writeFile(saved.filePath, external)
  await fs.utimes(saved.filePath, stat.atime, stat.mtime)
  f.state.project.label = "Local edit"
  assert.equal((await f.save()).error.code, "document_conflict")
  assert.deepEqual(await fs.readFile(saved.filePath), external)
  const copy = await f.save(path.join(f.root, "local-copy.rxncanvas"))
  assert.equal(copy.error, undefined)
  await f.documents.forget("study")
  assert.equal((await f.documents.open(copy.filePath)).overview.project.label, "Local edit")
})

test("missing originals reject save and preserve the previous document", async t => {
  const f = await setup(t)
  const saved = await f.save(path.join(f.root, "study.rxncanvas"))
  const before = await fs.readFile(saved.filePath)
  f.sources.push({ id: "missing", sha256: "a".repeat(64), position: 0 })
  await assert.rejects(f.save(), /required original/)
  assert.deepEqual(await fs.readFile(saved.filePath), before)
})

test("explicit Save As can replace a confirmed conflicting path but rejects changes after confirmation", async t => {
  const f = await setup(t)
  const saved = await f.save(path.join(f.root, "study.rxncanvas"))
  const external = await fs.readFile(saved.filePath)
  external.write("Other", external.indexOf(Buffer.from("Study")))
  await fs.writeFile(saved.filePath, external)
  f.state.project.label = "Local edit"
  assert.equal((await f.save()).error.code, "document_conflict")
  const confirmed = await fileVersion(saved.filePath)
  await fs.appendFile(saved.filePath, "another change")
  assert.equal((await f.save(saved.filePath, [], confirmed)).error.code, "document_conflict")
  const current = await fileVersion(saved.filePath)
  assert.equal((await f.save(saved.filePath, [], current)).error, undefined)
  await fs.rm(saved.filePath)
  f.state.project.label = "Recreated"
  assert.equal((await f.save()).error.code, "document_conflict")
  assert.equal((await f.save(saved.filePath, [], null)).error, undefined)
  await f.documents.forget("study")
  assert.equal((await f.documents.open(saved.filePath)).overview.project.label, "Recreated")
})

test("a failed Save As preserves destination and allows retry from the new local baseline", async t => {
  const f = await setup(t)
  const original = await f.save(path.join(f.root, "original.rxncanvas"))
  f.state.project.label = "Updated"
  assert.ok((await f.save(path.join(f.root, "absent", "copy.rxncanvas"))).error)
  assert.equal(f.documents.get("study").filePath, original.filePath)
  assert.equal((await f.save()).error, undefined)
  await f.documents.forget("study")
  assert.equal((await f.documents.open(original.filePath)).overview.project.label, "Updated")
})

test("discarding after a failed publication does not publish local database edits", async t => {
  const f = await setup(t)
  const saved = await f.save(path.join(f.root, "study.rxncanvas"))
  const before = await fs.readFile(saved.filePath)
  f.state.project.label = "Unsaved"
  assert.ok((await f.save(path.join(f.root, "absent", "copy.rxncanvas"))).error)
  await f.documents.forget("study")
  assert.deepEqual(await fs.readFile(saved.filePath), before)
  assert.equal((await f.documents.open(saved.filePath)).overview.project.label, "Study")
})

test("same document opens share one session; a copied document stays independent", async t => {
  const f = await setup(t)
  const saved = await f.save(path.join(f.root, "study.rxncanvas"))
  assert.equal((await f.documents.open(saved.filePath)).alreadyOpen, true)
  const copyPath = path.join(f.root, "copied.rxncanvas")
  await fs.copyFile(saved.filePath, copyPath)
  assert.notEqual((await f.documents.open(copyPath)).projectId, "study")
  await f.documents.forget("study")
  const results = await Promise.all([f.documents.open(saved.filePath), f.documents.open(saved.filePath)])
  assert.equal(results[0].projectId, results[1].projectId)
  assert.equal(results.filter(result => result.alreadyOpen).length, 1)
})

test("disposal waits for an in-flight open and leaves no editing cache", async t => {
  const f = await setup(t)
  const saved = await f.save(path.join(f.root, "study.rxncanvas"))
  await f.documents.forget("study")
  await Promise.allSettled([f.documents.open(saved.filePath), f.documents.dispose()])
  assert.equal(f.documents.sessions.size, 0)
  await assert.rejects(fs.stat(f.documents.root), { code: "ENOENT" })
  await assert.rejects(f.documents.open(saved.filePath), /closed/)
})

test("cache cleanup failure cannot reopen a closed worker session", async t => {
  const f = await setup(t)
  const saved = await f.save(path.join(f.root, "study.rxncanvas"))
  const session = f.documents.get("study")
  const originalRm = fs.rm
  fs.rm = async (target, options) => {
    if (target === session.projectDirectory) throw new Error("cache busy")
    return originalRm(target, options)
  }
  try {
    session.closing = true
    await assert.rejects(f.documents.open(saved.filePath), /closing/)
    await f.documents.forget("study")
    assert.equal(f.documents.get("study"), undefined)
  } finally { fs.rm = originalRm }
})

test("concurrent projects cannot claim the same Save As destination", async t => {
  const f = await setup(t)
  await f.documents.create("second", initialChanges(project("Second")))
  const target = path.join(f.root, "same.rxncanvas")
  const results = await Promise.allSettled([
    f.save(target),
    f.documents.save("second", { tables: {}, sources: [], images: [] }, 0, target),
  ])
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1)
  assert.match(results.find(result => result.status === "rejected").reason.message, /another project/)
})

test("delete, save, undo restores an original excluded from the deleted snapshot", async t => {
  const f = await setup(t)
  const rawPath = path.join(f.root, "source.log")
  await fs.writeFile(rawPath, "immutable original")
  const source = await stageSource(f.documents, "study", rawPath)
  const ref = { id: source.id, sha256: source.checksum.slice(7), position: 0 }
  f.sources.push(ref)
  const saved = await f.save(path.join(f.root, "study.rxncanvas"))
  f.sources.pop()
  await f.save()
  const reader = new ProjectDocuments(path.join(f.root, "reader"))
  try { assert.deepEqual((await reader.open(saved.filePath)).overview.sources, []) }
  finally { await reader.dispose() }
  f.sources.push(ref)
  assert.equal((await f.save()).error, undefined)
  await f.documents.forget("study")
  const reopened = await f.documents.open(saved.filePath)
  assert.equal(reopened.overview.sources[0].sha256, ref.sha256)
  const original = await f.documents.request(reopened.projectId, "materialize", { sourceId: ref.id, sha256: ref.sha256 })
  assert.equal(await fs.readFile(original.filePath, "utf8"), "immutable original")
})
