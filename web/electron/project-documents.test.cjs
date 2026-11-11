const assert = require("node:assert/strict")
const fs = require("node:fs/promises")
const os = require("node:os")
const path = require("node:path")
const test = require("node:test")
const promiseFs = require("node:fs/promises")
const { ProjectDocuments } = require("./project-documents.cjs")
const { materializeImportSourceFile } = require("./project-store.cjs")

function content(label = "Study", files = []) {
  return JSON.stringify({
    schemaVersion: 2, packageKind: "rxncanvas-project",
    project: { id: "study", label }, files,
    canvases: [{ id: "canvas-1", label: "Path", nodes: [], edges: [], barriers: [],
      annotations: [{ id: "image", type: "image", dataUrl: "data:image/png;base64,AA==", position: { x: 0, y: 0 }, width: 40, height: 30 }],
      viewport: { x: 0, y: 0, zoom: 1 }, selectedNodeIds: [], selectedEdgeIds: [], selectedBarrierIds: [] }],
    activeCanvasId: "canvas-1",
  })
}

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-documents-test-"))
  const documents = new ProjectDocuments(path.join(root, "session"))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  return { root, documents }
}

test("ordinary save produces a portable document with exact original source bytes and images", async (t) => {
  const { root, documents } = await setup(t)
  const session = await documents.create(content())
  const raw = Buffer.from([0, 255, 10, 13, 97, 98, 99])
  const rawPath = path.join(root, "original.log")
  await fs.writeFile(rawPath, raw)
  const source = await materializeImportSourceFile(session.projectDirectory, { id: "source", name: "original.log", sourcePath: rawPath }, 0)
  const snapshot = content("Study", [{ ...source, kind: "Gaussian", status: "parsed", parse: { parsed: true } }])
  const saved = await documents.save(snapshot, path.join(root, "Ni-fxc.rxncanvas"))
  assert.equal((await fs.stat(saved.filePath)).isFile(), true)
  assert.equal(saved.filePath, documents.get("study").filePath)
  await fs.rm(rawPath)
  await documents.dispose()
  const otherComputer = new ProjectDocuments(path.join(root, "other-computer"))
  const opened = await otherComputer.open(saved.filePath)
  const project = JSON.parse(opened.content)
  assert.deepEqual(await fs.readFile(path.join(opened.projectDirectory, project.files[0].storedPath)), raw)
  assert.equal(project.files[0].sourcePath, undefined)
  assert.equal(project.canvases[0].annotations[0].dataUrl, "data:image/png;base64,AA==")
  await otherComputer.save(content("Edited elsewhere", project.files))
  const reopened = await new ProjectDocuments(path.join(root, "third-session")).open(saved.filePath)
  assert.equal(JSON.parse(reopened.content).project.label, "Edited elsewhere")
})

test("save as switches the destination; later ordinary saves leave the original untouched", async (t) => {
  const { root, documents } = await setup(t)
  await documents.create(content())
  const original = await documents.save(content("Original"), path.join(root, "original.rxncanvas"))
  const originalBytes = await fs.readFile(original.filePath)
  const copy = await documents.save(content("Copy"), path.join(root, "copy.rxncanvas"))
  await documents.save(content("Copy edited"))
  assert.deepEqual(await fs.readFile(original.filePath), originalBytes)
  assert.equal(documents.get("study").filePath, copy.filePath)
  const opened = await new ProjectDocuments(path.join(root, "reader")).open(copy.filePath)
  assert.equal(JSON.parse(opened.content).project.label, "Copy edited")
})

test("missing originals reject save and preserve the previous document", async (t) => {
  const { root, documents } = await setup(t)
  await documents.create(content())
  const saved = await documents.save(content(), path.join(root, "study.rxncanvas"))
  const before = await fs.readFile(saved.filePath)
  await assert.rejects(documents.save(content("Broken", [{
    id: "missing", name: "missing.log", kind: "Gaussian", status: "parsed",
    storedPath: "sources/missing.log", parse: { parsed: true },
  }])), /missing\.log/)
  assert.deepEqual(await fs.readFile(saved.filePath), before)
})

test("a failed save as keeps the active destination and subsequent saves remain possible", async (t) => {
  const { root, documents } = await setup(t)
  await documents.create(content())
  const original = await documents.save(content(), path.join(root, "original.rxncanvas"))
  const blocked = path.join(root, "directory.rxncanvas")
  await fs.mkdir(blocked)
  await assert.rejects(documents.save(content("Failed"), blocked))
  assert.equal(documents.get("study").filePath, original.filePath)
  await documents.save(content("Recovered"))
})

test("discarding unsaved workspace edits does not change the saved file", async (t) => {
  const { root, documents } = await setup(t)
  await documents.create(content())
  const saved = await documents.save(content("Saved"), path.join(root, "study.rxncanvas"))
  await documents.forget("study")
  const opened = await documents.open(saved.filePath)
  assert.equal(JSON.parse(opened.content).project.label, "Saved")
})

test("opening the same document twice keeps one session; copies with shared ids stay independent", async (t) => {
  const { root, documents } = await setup(t)
  await documents.create(content())
  const saved = await documents.save(content(), path.join(root, "study.rxncanvas"))
  assert.equal((await documents.open(saved.filePath)).alreadyOpen, true)
  const copyPath = path.join(root, "copied.rxncanvas")
  await fs.copyFile(saved.filePath, copyPath)
  const copy = await documents.open(copyPath)
  assert.notEqual(JSON.parse(copy.content).project.id, "study")
  assert.equal(documents.get("study").filePath, saved.filePath)
})

test("simultaneous opens of the same document share one editing session", async (t) => {
  const { root, documents } = await setup(t)
  await documents.create(content())
  const saved = await documents.save(content(), path.join(root, "study.rxncanvas"))
  await documents.forget("study")
  const results = await Promise.all([documents.open(saved.filePath), documents.open(saved.filePath)])
  assert.equal(results[0].projectDirectory, results[1].projectDirectory)
  assert.equal(results.filter((result) => result.alreadyOpen).length, 1)
  assert.equal(documents.sessions.size, 1)
})

test("disposal waits for an in-flight open and leaves no editing cache", async (t) => {
  const { root, documents } = await setup(t)
  await documents.create(content())
  const saved = await documents.save(content(), path.join(root, "study.rxncanvas"))
  await documents.forget("study")
  const opening = documents.open(saved.filePath)
  const disposing = documents.dispose()
  await Promise.allSettled([opening, disposing])
  assert.equal(documents.sessions.size, 0)
  await assert.rejects(fs.stat(documents.root), { code: "ENOENT" })
  await assert.rejects(documents.open(saved.filePath), /closed/)
})

test("a failed session removal restores the session and a closing document cannot reopen", async (t) => {
  const { root, documents } = await setup(t)
  await documents.create(content())
  const saved = await documents.save(content(), path.join(root, "study.rxncanvas"))
  const session = documents.get("study")
  const originalRm = promiseFs.rm
  promiseFs.rm = async (target, options) => {
    if (target === session.projectDirectory) throw new Error("temporary cache is busy")
    return originalRm(target, options)
  }
  try {
    session.closing = true
    await assert.rejects(documents.open(saved.filePath), /closing/)
    await assert.rejects(documents.forget("study"), /busy/)
    assert.equal(documents.get("study"), session)
    assert.equal(session.closing, false)
  } finally {
    promiseFs.rm = originalRm
  }
  await documents.forget("study")
  assert.equal(documents.get("study"), undefined)
})

test("concurrent projects cannot claim the same Save As destination", async (t) => {
  const { root, documents } = await setup(t)
  await documents.create(content("First"))
  const second = JSON.parse(content("Second"))
  second.project.id = "second"
  await documents.create(JSON.stringify(second))
  const target = path.join(root, "same.rxncanvas")
  const results = await Promise.allSettled([
    documents.save(content("First"), target),
    documents.save(JSON.stringify(second), target),
  ])
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1)
  assert.match(results.find((result) => result.status === "rejected").reason.message, /another project/)
})

test("an archive omits removed source bytes even if an import left them in its editing cache", async (t) => {
  const { root, documents } = await setup(t)
  const session = await documents.create(content())
  await fs.writeFile(path.join(session.projectDirectory, "sources", "removed.log"), "private removed data")
  const saved = await documents.save(content(), path.join(root, "study.rxncanvas"))
  const reopened = await new ProjectDocuments(path.join(root, "reader")).open(saved.filePath)
  await assert.rejects(fs.stat(path.join(reopened.projectDirectory, "sources", "removed.log")), { code: "ENOENT" })
})
