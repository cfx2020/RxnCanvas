const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const test = require("node:test")

const { recordRecentProjectState } = require("./recent-projects.cjs")
const { ProjectDocuments } = require("./project-documents.cjs")

const mainPath = path.join(__dirname, "main.cjs")
const mainSource = fs.readFileSync(mainPath, "utf8")
const preloadPath = path.join(__dirname, "preload.cjs")
const preloadSource = fs.readFileSync(preloadPath, "utf8")

function handlerSource(channel, nextChannel) {
  const start = mainSource.indexOf(`ipcMain.handle("${channel}"`)
  const end = mainSource.indexOf(`ipcMain.handle("${nextChannel}"`, start)
  assert.notEqual(start, -1, `${channel} handler missing`)
  assert.notEqual(end, -1, `${nextChannel} handler missing`)
  return mainSource.slice(start, end)
}

function documentSaveHandler(dependencies) {
  const body = mainSource.match(/async function saveProjectDocument\(payload, automatic = false\) \{([\s\S]*?)\n\}/)[1]
  return new Function(...Object.keys(dependencies), `return async function saveProjectDocument(payload, automatic = false) {${body}\n}`)(...Object.values(dependencies))
}

test("manual save chooses a location once, Save As switches it, and auto save does not open dialogs", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-save-ipc-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const documents = new ProjectDocuments(path.join(root, "sessions"))
  const content = JSON.stringify({ schemaVersion: 2, packageKind: "rxncanvas-project", project: { id: "study", label: "Study" }, files: [], canvases: [] })
  await documents.create(content)
  let dialogs = 0
  const recent = []
  const save = documentSaveHandler({
    projectDocuments: documents, projectIdentityFromContent: (content) => JSON.parse(content).project,
    projectLifecycleGeneration: () => 0, currentProjectId: "other",
    app: { getPath: () => root }, path,
    dialog: { showSaveDialog: async () => ({ canceled: false, filePath: path.join(root, `save-${++dialogs}.rxncanvas`) }) },
    rememberRecentProject: async (filePath, options) => recent.push({ filePath, options }),
  })
  assert.equal((await save({ content }, true)).canceled, true)
  assert.equal(dialogs, 0)
  const first = await save({ content })
  assert.equal(dialogs, 1)
  assert.equal((await save({ content })).filePath, first.filePath)
  const second = await save({ content, saveAs: true })
  assert.equal(dialogs, 2)
  assert.equal((await save({ content }, true)).filePath, second.filePath)
  assert.equal(dialogs, 2)
  assert.ok(recent.every((entry) => entry.options.active === false))
})

test("save cancellation keeps the document untitled and never creates a visible file", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-cancel-save-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const documents = new ProjectDocuments(path.join(root, "sessions"))
  const content = JSON.stringify({ schemaVersion: 2, packageKind: "rxncanvas-project", project: { id: "study" }, files: [], canvases: [] })
  await documents.create(content)
  const save = documentSaveHandler({
    projectDocuments: documents, projectIdentityFromContent: (content) => JSON.parse(content).project,
    projectLifecycleGeneration: () => 0, app: { getPath: () => root }, path,
    dialog: { showSaveDialog: async () => ({ canceled: true }) },
  })
  assert.equal((await save({ content })).canceled, true)
  assert.equal(documents.get("study").filePath, null)
  assert.deepEqual(fs.readdirSync(root), ["sessions"])
})

test("native close waits for the renderer listener when close arrives during startup", () => {
  const closeBody = mainSource.match(/window\.on\("close", \(event\) => \{([\s\S]*?)\n  \}\)/)?.[1]
  const navigationBody = mainSource.match(/window\.webContents\.on\("did-start-navigation",[\s\S]*?\{([\s\S]*?)\n  \}\)/)?.[1]
  const readyBody = mainSource.match(/ipcMain\.on\("rxncanvas:close-handler-ready", \(event\) => \{([\s\S]*?)\n\}\)/)?.[1]
  const confirmBody = mainSource.match(/ipcMain\.handle\("rxncanvas:confirm-close", \(event, approved\) => \{([\s\S]*?)\n\}\)/)?.[1]
  assert.ok(closeBody)
  assert.ok(navigationBody)
  assert.ok(readyBody)
  assert.ok(confirmBody)
  let prompts = 0
  let closed = 0
  let quits = 0
  let prevented = 0
  const window = { webContents: { send: () => { prompts++ } }, close: () => { closed++ } }
  const lifecycle = new Function("window", "app", `
    const closeApprovedWindows = new WeakSet()
    const closePendingWindows = new WeakSet()
    const closeReadyWindows = new WeakSet()
    const closeRequestSentWindows = new WeakSet()
    const runtimeSmokeExit = false
    const BrowserWindow = { fromWebContents: () => window }
    let quitRequested = false
    function sendCloseRequest(window) {
      ${mainSource.match(/function sendCloseRequest\(window\) \{([\s\S]*?)\n\}/)?.[1] ?? "throw new Error('sendCloseRequest missing')"}
    }
    return {
      close: (event) => {${closeBody}\n},
      navigate: (isMainFrame, isInPlace) => {${navigationBody}\n},
      ready: () => { const event = { sender: {} }; ${readyBody}\n},
      confirm: (approved) => { const event = {}; ${confirmBody}\n},
      requestQuit: () => { quitRequested = true },
    }
  `)(window, { quit: () => { quits++ } })
  const event = { preventDefault: () => { prevented++ } }
  lifecycle.close(event)
  assert.equal(prompts, 0, "the close request must wait until the renderer listener is registered")
  lifecycle.ready()
  assert.equal(prompts, 1, "registering the renderer listener must deliver the pending close request")
  lifecycle.ready()
  assert.equal(prompts, 1, "listener re-registration must not duplicate the close prompt")
  lifecycle.close(event)
  assert.equal(prompts, 1)
  assert.equal(prevented, 2)
  lifecycle.confirm(false)
  assert.equal(quits, 0)
  assert.equal(closed, 0)
  lifecycle.navigate(false, false)
  lifecycle.navigate(true, true)
  lifecycle.close(event)
  assert.equal(prompts, 2, "same-document navigation must retain the active renderer listener")
  lifecycle.confirm(false)
  lifecycle.navigate(true, false)
  lifecycle.close(event)
  assert.equal(prompts, 2, "close during a new document load must wait for its listener")
  lifecycle.ready()
  assert.equal(prompts, 3)
  lifecycle.confirm(false)
  lifecycle.requestQuit()
  lifecycle.close(event)
  assert.equal(prompts, 4)
  lifecycle.confirm(false)
  assert.equal(quits, 0)
  assert.equal(closed, 0)
  lifecycle.close(event)
  assert.equal(prompts, 5)
  lifecycle.confirm(true)
  assert.equal(closed, 1)
  assert.equal(quits, 0)
  const before = prevented
  lifecycle.close(event)
  assert.equal(prevented, before)
})

test("inactive autosave keeps the selected recent project active", () => {
  const projectA = "/projects/A.rxncanvas"
  const projectB = "/projects/B.rxncanvas"
  const state = recordRecentProjectState({
    projectPaths: [projectB],
    activeProjectPath: projectB,
  }, projectA, { active: false })

  assert.equal(state.activeProjectPath, path.resolve(projectB))
  assert.deepEqual(state.projectPaths, [path.resolve(projectB), path.resolve(projectA)])
})

test("main recent-project wrapper forwards active-state options", () => {
  const rememberBody = mainSource.match(/async function rememberRecentProject\(filePath, options = \{\}\) \{([\s\S]*?)\n\}/)?.[1]
  assert.ok(rememberBody, "rememberRecentProject body missing")
  assert.match(rememberBody, /recordRecentProjectState\([^\n]+, filePath, options\)/)
})

test("project lifecycle generations invalidate only the deleted project", () => {
  const generationMatch = mainSource.match(/function projectLifecycleGeneration\(projectId\) \{([\s\S]*?)\n\}/)
  const invalidateMatch = mainSource.match(/function invalidateProjectLifecycle\(projectId\) \{([\s\S]*?)\n\}/)
  assert.ok(generationMatch, "projectLifecycleGeneration body missing")
  assert.ok(invalidateMatch, "invalidateProjectLifecycle body missing")

  const lifecycle = new Function(`
    const projectLifecycleGenerationById = new Map()
    function projectLifecycleGeneration(projectId) {${generationMatch[1]}\n}
    function invalidateProjectLifecycle(projectId) {${invalidateMatch[1]}\n}
    return { projectLifecycleGeneration, invalidateProjectLifecycle }
  `)()

  assert.equal(lifecycle.projectLifecycleGeneration("project-a"), 0)
  assert.equal(lifecycle.projectLifecycleGeneration("project-b"), 0)
  assert.equal(lifecycle.invalidateProjectLifecycle("project-a"), 1)
  assert.equal(lifecycle.projectLifecycleGeneration("project-a"), 1)
  assert.equal(lifecycle.projectLifecycleGeneration("project-b"), 0)
})

test("project source inspection returns project-owned file metadata", () => {
  const inspectionBody = handlerSource(
    "rxncanvas:inspect-project-source-files",
    "rxncanvas:save-report-artifact",
  )

  assert.match(inspectionBody, /projectDirectoriesById\.get\(projectId\)/)
  assert.match(inspectionBody, /isSafeProjectRelativePath\(storedPath\)/)
  assert.match(inspectionBody, /sourceFileDiskMetadata\(path\.join\(projectDirectory, storedPath\)\)/)
  assert.match(inspectionBody, /return \{ id, storedPath, \.\.\.metadata \}/)
})

test("source preview parsing prefers the project copy and returns its checksum", () => {
  const previewBody = handlerSource(
    "rxncanvas:parse-source-preview",
    "rxncanvas:inspect-project-source-files",
  )
  const storedPathIndex = previewBody.indexOf("candidates.push(path.join(projectDirectory, storedPath))")
  const sourcePathIndex = previewBody.indexOf("candidates.push(sourcePath)")

  assert.notEqual(storedPathIndex, -1)
  assert.notEqual(sourcePathIndex, -1)
  assert.ok(storedPathIndex < sourcePathIndex)
  assert.match(previewBody, /sourceFileDiskMetadata\(sourceFilePath\)/)
  assert.match(previewBody, /parseChecksum: metadata\.checksum/)
})

test("preload exposes project source inspection to the renderer", () => {
  assert.match(
    preloadSource,
    /inspectProjectSourceFiles: \(payload\) => ipcRenderer\.invoke\("rxncanvas:inspect-project-source-files", payload\)/,
  )
  const closeSubscription = preloadSource.match(/onRequestClose: \(callback\) => \{([\s\S]*?)\n  \}/)?.[1]
  assert.match(closeSubscription ?? "", /ipcRenderer\.on\("rxncanvas:request-close", listener\)/)
  assert.match(closeSubscription ?? "", /ipcRenderer\.send\("rxncanvas:close-handler-ready"\)/)
})
