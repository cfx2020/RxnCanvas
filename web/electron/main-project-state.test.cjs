const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const test = require("node:test")

const { recordRecentProjectState } = require("./recent-projects.cjs")
const { ProjectDocuments } = require("./project-documents.cjs")
const { projectDocumentPath } = require("./project-documents.cjs")
const { fileVersion } = require("./project-publication.cjs")
const { initialChanges } = require("./test-fixtures/project.cjs")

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
  const directoryBody = mainSource.match(/async function defaultProjectDirectory\(\) \{([\s\S]*?)\n\}/)[1]
  return new Function("fs", ...Object.keys(dependencies), `
    async function defaultProjectDirectory() {${directoryBody}\n}
    return async function saveProjectDocument(payload, automatic = false) {${body}\n}
  `)(fs.promises, ...Object.values(dependencies))
}

test("project error dialogs belong to their window and return an explicit recovery choice", async () => {
  const source = handlerSource("rxncanvas:show-project-notice", "rxncanvas:import-source-files")
  let handler
  const calls = []
  const window = { isDestroyed: () => false }
  let response = 0
  new Function("ipcMain", "BrowserWindow", "dialog", source)(
    { handle: (_channel, callback) => { handler = callback } },
    { fromWebContents: () => window },
    { showMessageBox: async (...args) => { calls.push(args); return { response } } },
  )
  const payload = { title: "Could not save Study", message: "Changed externally", allowSaveAs: true }
  assert.deepEqual(await handler({ sender: {} }, payload), { action: "saveAs" })
  assert.equal(calls[0][0], window)
  assert.deepEqual(calls[0][1].buttons, ["Save As…", "Keep Editing"])
  assert.equal(calls[0][1].cancelId, 1)
  response = 1
  assert.deepEqual(await handler({ sender: {} }, payload), { action: "dismiss" })
  response = 0
  assert.deepEqual(await handler({ sender: {} }, { ...payload, allowSaveAs: false }), { action: "dismiss" })
  assert.deepEqual(calls[2][1].buttons, ["OK"])
})

test("manual save chooses a location once, Save As switches it, and auto save does not open dialogs", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-save-ipc-"))
  const documents = new ProjectDocuments(path.join(root, "sessions"))
  t.after(async () => { await documents.dispose(); fs.rmSync(root, { recursive: true, force: true }) })
  await documents.create("study", initialChanges())
  let dialogs = 0
  const defaultPaths = []
  const recent = []
  const save = documentSaveHandler({
    projectDocuments: documents, projectDocumentPath, fileVersion,
    projectLifecycleGeneration: () => 0, currentProjectId: "other",
    app: { getPath: () => root }, path,
    dialog: { showSaveDialog: async (options) => {
      defaultPaths.push(options.defaultPath)
      assert.ok(fs.statSync(path.dirname(options.defaultPath)).isDirectory())
      return { canceled: false, filePath: path.join(root, `save-${++dialogs}.rxncanvas`) }
    } },
    rememberRecentProject: async (filePath, options) => recent.push({ filePath, options }),
  })
  const payload = () => ({ projectId: "study", revision: documents.get("study").revision, changes: { tables: {}, sources: [], images: [] } })
  assert.equal((await save(payload(), true)).canceled, true)
  assert.equal(dialogs, 0)
  const first = await save({ ...payload(), defaultName: "Study.rxncanvas" })
  assert.equal(dialogs, 1)
  assert.equal(defaultPaths[0], path.join(root, "rxncanvas", "Study.rxncanvas"))
  assert.equal((await save(payload())).filePath, first.filePath)
  const second = await save({ ...payload(), saveAs: true })
  assert.equal(dialogs, 2)
  assert.equal(defaultPaths[1], first.filePath)
  assert.equal((await save(payload(), true)).filePath, second.filePath)
  assert.equal(dialogs, 2)
  assert.ok(recent.every((entry) => entry.options.active === false))
})

test("save cancellation keeps the document untitled and never creates a visible file", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-cancel-save-"))
  const documents = new ProjectDocuments(path.join(root, "sessions"))
  t.after(async () => { await documents.dispose(); fs.rmSync(root, { recursive: true, force: true }) })
  await documents.create("study", initialChanges())
  const save = documentSaveHandler({
    projectDocuments: documents, projectDocumentPath, fileVersion,
    projectLifecycleGeneration: () => 0, app: { getPath: () => root }, path,
    dialog: { showSaveDialog: async () => ({ canceled: true }) },
  })
  assert.equal((await save({ projectId: "study", revision: 0, changes: { tables: {}, sources: [], images: [] } })).canceled, true)
  assert.equal(documents.get("study").filePath, null)
  assert.deepEqual(fs.readdirSync(path.join(root, "rxncanvas")), [])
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

test("preload exposes database requests and the native close handshake", () => {
  assert.match(
    preloadSource,
    /projectRequest: \(payload\) => ipcRenderer\.invoke\("rxncanvas:project-request", payload\)/,
  )
  const closeSubscription = preloadSource.match(/onRequestClose: \(callback\) => \{([\s\S]*?)\n  \}/)?.[1]
  assert.match(closeSubscription ?? "", /ipcRenderer\.on\("rxncanvas:request-close", listener\)/)
  assert.match(closeSubscription ?? "", /ipcRenderer\.send\("rxncanvas:close-handler-ready"\)/)
})
