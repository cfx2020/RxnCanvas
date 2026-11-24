const { recordPerformanceEvent } = require("./performance-log.cjs")
recordPerformanceEvent("main-entry")
const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, shell } = require("electron")
const { execFile } = require("node:child_process")
const fs = require("node:fs/promises")
const path = require("node:path")
const { fileURLToPath } = require("node:url")
const crypto = require("node:crypto")
const { ProjectDocuments } = require("./project-documents.cjs")
const { getEngineStatus, runEngineRequest, shutdownEngineWorkers } = require("./engine-bridge.cjs")
const { buildImportIssueDialog } = require("./import-issues.cjs")
const {
  defaultImportStoredPathForFile,
  materializeImportSourceFile,
  projectStoredPathForSourcePath,
  readProjectContent,
  sourceFileDiskMetadata,
} = require("./project-store.cjs")
const {
  loadRecentProjectsState,
  saveRecentProjectsState,
  recordRecentProjectState,
  removeRecentProjectState,
  recentProjectLabel,
} = require("./recent-projects.cjs")
const {
  loadPreferences,
  patchPreferences,
} = require("./preferences-store.cjs")
const {
  appLabel,
  macApplicationIconDataUrl,
  openFileWithApp,
  resolveOpenerApp,
  resolveSourceOpenerApps,
  sourceOpenerProfile,
} = require("./source-openers.cjs")

const sourceParsePendingWarningCodes = new Set(["parse_deferred", "parse_queued", "parse_running"])
const desktopImportRejectedWarningCodes = new Set([
  "unsupported_format",
  "parse_failed",
  "import_parse_failed",
  "cclib_parse_empty",
  "cclib_parse_failed",
  "cclib_unavailable",
  "full_file_read_failed",
  "source_file_too_large",
  "source_materialize_failed",
  "import_preview_missing",
  "import_preview_failed",
])
const latestSourceImportGenerationByKey = new Map()
let sourceImportGeneration = 0

const devServerUrl = process.env.RXNCANVAS_DESKTOP_DEV_SERVER
const runtimeSmokeExit = process.argv.includes("--rxncanvas-smoke-exit")
const runtimeStartupRestoreSmoke = process.env.RXNCANVAS_DESKTOP_SMOKE_STARTUP_RESTORE === "1"
const runtimeSmokeTimeoutMs = Number.parseInt(process.env.RXNCANVAS_DESKTOP_SMOKE_TIMEOUT_MS || "12000", 10)
const userDataDirectoryOverride = process.env.RXNCANVAS_DESKTOP_USER_DATA_DIR
const macTrafficLightPosition = { x: 18, y: 12 }
let recentProjectPaths = []
let activeProjectPath = null
let recentProjectsStorePath = null
let currentProjectDirectory = null
let currentProjectId = null
let recentProjectsPersistence = Promise.resolve()
let startupProjectRestorePromise = null
let startupProjectRestoreConsumed = false
const projectDirectoriesById = new Map()
const projectLifecycleGenerationById = new Map()
const projectImportJobs = new Map()
let projectDocuments
let quitRequested = false
const closeApprovedWindows = new WeakSet()
const closePendingWindows = new WeakSet()
const closeReadyWindows = new WeakSet()
const closeRequestSentWindows = new WeakSet()

function createMainWindow() {
  projectDocuments = new ProjectDocuments(path.join(userDataDirectory(), "document-workspaces", `rxncanvas-documents-${process.pid}-${crypto.randomUUID()}`))
  const window = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1040,
    minHeight: 720,
    backgroundColor: "#eef6f8",
    icon: desktopWindowIconPath(),
    show: false,
    title: "RxnCanvas",
    titleBarStyle: process.platform === "darwin" ? "hidden" : "default",
    ...(process.platform === "darwin" ? { trafficLightPosition: macTrafficLightPosition } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  installMacWindowControls(window)
  installWindowStateBridge(window)
  installRendererNavigationGuards(window)
  window.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
    if (!isMainFrame || isInPlace) return
    closeReadyWindows.delete(window)
    closeRequestSentWindows.delete(window)
  })
  window.on("close", (event) => {
    if (runtimeSmokeExit || closeApprovedWindows.has(window)) return
    event.preventDefault()
    if (closePendingWindows.has(window)) return
    closePendingWindows.add(window)
    sendCloseRequest(window)
  })
  const documents = projectDocuments
  window.on("closed", () => {
    if (projectDocuments === documents) {
      projectDocuments = null
      latestSourceImportGenerationByKey.clear()
      projectDirectoriesById.clear()
      currentProjectDirectory = null
      currentProjectId = null
    }
    void Promise.allSettled([...projectImportJobs.values()].flatMap((jobs) => [...jobs])).then(() => documents.dispose())
  })

  if (runtimeSmokeExit) {
    if (runtimeStartupRestoreSmoke) prepareStartupProjectRestore()
    installRuntimeSmokeExit(window)
  } else {
    prepareStartupProjectRestore()
  }
  window.once("ready-to-show", () => {
    window.maximize()
    window.show()
  })

  if (devServerUrl) {
    void window.loadURL(devServerUrl)
  } else {
    void window.loadFile(path.join(__dirname, "..", "dist", "index.html"))
  }

  return window
}

function installRendererNavigationGuards(window) {
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
  window.webContents.on("will-navigate", (event, targetUrl) => {
    if (rendererNavigationAllowed(targetUrl)) return
    event.preventDefault()
  })
}

function rendererNavigationAllowed(targetUrl) {
  try {
    const target = new URL(targetUrl)
    if (devServerUrl) return target.origin === new URL(devServerUrl).origin
    if (target.protocol !== "file:") return false
    const rendererEntry = path.resolve(__dirname, "..", "dist", "index.html")
    return path.resolve(fileURLToPath(target)) === rendererEntry
  } catch {
    return false
  }
}

function windowStatePayload(window) {
  return {
    isFullScreen: typeof window.isFullScreen === "function" ? window.isFullScreen() : false,
    isMaximized: typeof window.isMaximized === "function" ? window.isMaximized() : false,
  }
}

function sendWindowState(window) {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return
  window.webContents.send("rxncanvas:window-state-changed", windowStatePayload(window))
}

function installWindowStateBridge(window) {
  const notifySoon = () => {
    sendWindowState(window)
    setTimeout(() => sendWindowState(window), 0)
  }
  window.on("maximize", notifySoon)
  window.on("unmaximize", notifySoon)
  window.on("enter-full-screen", notifySoon)
  window.on("leave-full-screen", notifySoon)
  window.on("restore", notifySoon)
  window.webContents.on("did-finish-load", notifySoon)
}

function installMacWindowControls(window) {
  if (process.platform !== "darwin") return
  const keepControlsVisible = () => {
    if (window.isDestroyed()) return
    if (typeof window.setWindowButtonVisibility === "function") {
      window.setWindowButtonVisibility(true)
    }
    if (typeof window.setWindowButtonPosition === "function") {
      window.setWindowButtonPosition(macTrafficLightPosition)
    }
  }
  const keepControlsVisibleAfterNativeStateChange = () => {
    keepControlsVisible()
    setTimeout(keepControlsVisible, 0)
  }

  keepControlsVisible()
  window.on("show", keepControlsVisibleAfterNativeStateChange)
  window.on("focus", keepControlsVisibleAfterNativeStateChange)
  window.on("blur", keepControlsVisibleAfterNativeStateChange)
  window.on("enter-full-screen", keepControlsVisibleAfterNativeStateChange)
  window.on("leave-full-screen", keepControlsVisibleAfterNativeStateChange)
}

function prepareStartupProjectRestore() {
  startupProjectRestoreConsumed = false
  startupProjectRestorePromise = restoreRecentProjectPayloads()
}

async function restoreRecentProjectPayloads(documents = projectDocuments) {
  const payloads = []
  let activePayload = null
  let state = { projectPaths: recentProjectPaths, activeProjectPath }
  let removedInvalidRecentProject = false
  for (const filePath of startupRestoreProjectPaths()) {
    try {
      const isFile = filePath.toLowerCase().endsWith(".rxncanvas") && (await fs.stat(filePath)).isFile()
      if (documents !== projectDocuments) return []
      if (!isFile) {
        state = removeRecentProjectState(state, filePath)
        removedInvalidRecentProject = true
        continue
      }
      const projectPackage = await readProjectPackageWithValidation(filePath, documents)
      if (documents !== projectDocuments) return []
      const restoredPath = filePath
      state = recordRecentProjectState(state, restoredPath, { active: false })
      const payload = {
        filePath,
        alreadyOpen: projectPackage.alreadyOpen,
        projectDirectory: projectPackage.projectDirectory,
        content: projectPackage.content,
        validation: projectPackage.validation,
        source: "startup",
      }
      payloads.push(payload)
      if (!activePayload && activeProjectPath && runtimeProjectComparisonKey(restoredPath) === runtimeProjectComparisonKey(activeProjectPath)) {
        activePayload = payload
      }
    } catch (error) {
      if (documents !== projectDocuments) return []
      state = removeRecentProjectState(state, filePath)
      removedInvalidRecentProject = true
      console.warn(`Could not restore recent RxnCanvas project ${filePath}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (documents !== projectDocuments) return []
  if (payloads.length === 0 && !removedInvalidRecentProject) return []
  if (payloads.length > 0) {
    activePayload = activePayload ?? payloads[0]
    const activePath = activePayload.filePath
    state = recordRecentProjectState(state, activePath)
  }
  recentProjectPaths = state.projectPaths
  activeProjectPath = state.activeProjectPath
  await persistRecentProjects()
  if (documents !== projectDocuments) return []
  if (removedInvalidRecentProject) installApplicationMenu()
  if (!activePayload) return []
  const orderedPayloads = [
    ...payloads.filter((payload) => payload !== activePayload),
    activePayload,
  ]
  registerRestoredProjectDirectories(orderedPayloads)
  return orderedPayloads
}

function registerRestoredProjectDirectories(payloads) {
  for (const payload of payloads) {
    if (!payload.projectDirectory) continue
    const identity = projectIdentityFromContent(payload.content)
    if (identity?.id) projectDirectoriesById.set(identity.id, payload.projectDirectory)
  }
}

function startupRestoreProjectPaths() {
  const paths = uniqueRuntimeProjectPaths(recentProjectPaths)
  const activeKey = activeProjectPath ? runtimeProjectComparisonKey(activeProjectPath) : null
  const withoutActive = activeKey
    ? paths.filter((filePath) => runtimeProjectComparisonKey(filePath) !== activeKey)
    : paths
  const ordered = []
  if (activeProjectPath) ordered.push(activeProjectPath)
  ordered.push(...withoutActive)
  return uniqueRuntimeProjectPaths(ordered)
}

function userDataDirectory() {
  return userDataDirectoryOverride || app.getPath("userData")
}

async function updatePreferences(patch) {
  const preferences = await patchPreferences(userDataDirectory(), patch)
  nativeTheme.themeSource = preferences.appearance
  broadcastPreferencesChanged(preferences)
  return preferences
}

function broadcastPreferencesChanged(preferences) {
  BrowserWindow.getAllWindows().forEach((window) => {
    if (!window.isDestroyed()) window.webContents.send("rxncanvas:preferences-changed", preferences)
  })
}

async function chooseExternalApplication(profile) {
  const result = await dialog.showOpenDialog({
    title: profile === "gaussian" ? "Choose GaussView" : "Choose text editor",
    message: profile === "gaussian" ? "Choose the application used to open Gaussian source files." : "Choose the application used to open text output files.",
    properties: process.platform === "darwin" ? ["openFile", "openDirectory"] : ["openFile"],
  })
  if (result.canceled || !result.filePaths[0]) return null
  const appPath = path.resolve(result.filePaths[0])
  return {
    appPath,
    label: appLabel(appPath),
  }
}

const chemicalClipboardFormatPattern = /(cdif|stru|chms|cdxm|cdx|cdxml|chem|chemical|molfile|mdl|mol|rxn|skc|com\.cambridgesoft|public\.utf8|text|xml|html)/i
const maxClipboardPayloadChars = 2 * 1024 * 1024
const chemicalClipboardWriteFormats = {
  cdxml: [
    "chemical/x-cdxml",
    "com.revvity.cdxml",
    "com.perkinelmer.cdxml",
    "com.cambridgesoft.cdxml",
    "CdxM",
    "com.cambridgesoft.CDXML",
    "com.cambridgesoft.ChemDraw CDXML",
    "public.xml",
  ],
  cdx: [
    "chemical/x-cdx",
    "com.revvity.cdx",
    "com.perkinelmer.cdx",
    "com.revvity.chemdraw.cdx-clipboard",
    "com.perkinelmer.chemdraw.cdx-clipboard",
    "com.revvity.chemdraw.structure",
    "com.perkinelmer.chemdraw.structure",
    "com.cambridgesoft.cdx",
    "com.cambridgesoft.CDX",
    "com.cambridgesoft.ChemDraw CDX",
    "CHMS",
    "CDIF",
    "STRU",
  ],
  molfile: [
    "chemical/x-mdl-molfile",
    "chemical/x-mdl-mol",
    "com.revvity.external.mdl3000",
    "com.perkinelmer.external.mdl3000",
    "com.mdli.molfile",
  ],
  ket: [
    "chemical/x-indigo-ket",
    "application/x-indigo-ket",
  ],
}
const macChemicalClipboardWriteFormats = {
  cdxml: [
    "com.revvity.cdxml",
    "com.perkinelmer.cdxml",
    "com.cambridgesoft.cdxml",
    "public.xml",
  ],
  cdx: [
    "com.revvity.chemdraw.cdx-clipboard",
    "com.perkinelmer.chemdraw.cdx-clipboard",
    "com.revvity.cdx",
    "com.perkinelmer.cdx",
    "com.cambridgesoft.cdx",
  ],
  molfile: [
    "com.revvity.external.mdl3000",
    "com.perkinelmer.external.mdl3000",
    "com.mdli.molfile",
  ],
  ket: ["com.rxncanvas.ket"],
}
let pendingMacClipboardWrite = Promise.resolve()
const macClipboardWriterScript = `
ObjC.import("AppKit")
var input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
var entries = JSON.parse(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(input, $.NSUTF8StringEncoding)))
var item = $.NSPasteboardItem.alloc.init
entries.forEach(function(entry) {
  var data = $.NSData.alloc.initWithBase64EncodedStringOptions(entry.data, 0)
  if (!item.setDataForType(data, entry.format)) throw new Error("Could not prepare clipboard format " + entry.format)
})
var pasteboard = $.NSPasteboard.generalPasteboard
pasteboard.clearContents
if (!pasteboard.writeObjects($.NSArray.arrayWithObject(item))) throw new Error("Could not write chemical clipboard")
`

function chemicalClipboardPayloads(formats) {
  const payloads = []
  const seen = new Set()
  // Electron omits custom macOS types from availableFormats; read the native aliases too.
  const candidates = process.platform === "darwin"
    ? new Set([...formats, ...Object.values(macChemicalClipboardWriteFormats).flat()])
    : formats
  for (const format of candidates) {
    if (!chemicalClipboardFormatPattern.test(format)) continue
    try {
      const buffer = clipboard.readBuffer(format)
      const decoded = cdxBase64FromClipboardBuffer(format, buffer) || decodeClipboardBuffer(buffer)
      if (!decoded || seen.has(decoded)) continue
      seen.add(decoded)
      payloads.push({ format, text: clampClipboardText(decoded) })
    } catch (_error) {
      // A native format may be advertised but unreadable.
    }
  }
  return payloads
}

function clampClipboardText(text) {
  return text.length > maxClipboardPayloadChars ? text.slice(0, maxClipboardPayloadChars) : text
}

function decodeClipboardBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return ""
  const hasUtf16Pattern = buffer.length > 3 && (
    (buffer[0] === 0xff && buffer[1] === 0xfe)
    || (buffer[0] === 0xfe && buffer[1] === 0xff)
    || buffer.subarray(0, Math.min(buffer.length, 80)).filter((byte, index) => index % 2 === 1 && byte === 0).length > 12
  )
  const bytes = buffer[0] === 0xfe && buffer[1] === 0xff ? Buffer.from(buffer).swap16() : buffer
  const decoded = bytes.toString(hasUtf16Pattern ? "utf16le" : "utf8").replace(/^\ufeff/, "").replace(/\u0000/g, "")
  if (!decoded.trim()) return ""
  const printableRatio = decoded.replace(/[^\x09\x0a\x0d\x20-\x7e\u00a0-\uffff]/g, "").length / Math.max(decoded.length, 1)
  return printableRatio > 0.72 ? decoded : ""
}

function cdxBase64FromClipboardBuffer(format, buffer) {
  if (!isCdxClipboardFormat(format) || !Buffer.isBuffer(buffer) || buffer.length === 0) return ""
  const compactText = buffer.toString("utf8").replace(/\s+/g, "")
  if (isBase64CdxText(compactText)) return compactText
  if (buffer.subarray(0, 8).toString("ascii") === "VjCD0100") return buffer.toString("base64")
  return ""
}

function isCdxClipboardFormat(format) {
  return /(cdif|stru|chms|\bcdx\b|x-cdx|cdx-clipboard|chemdraw\.structure|com\.(revvity|perkinelmer|cambridgesoft)\.cdx)/i.test(format)
}

function isBase64CdxText(value) {
  if (!value || value.length < 16 || value.length % 4 !== 0 || !/^[a-z0-9+/]+={0,2}$/i.test(value)) return false
  try {
    return Buffer.from(value, "base64").subarray(0, 8).toString("ascii") === "VjCD0100"
  } catch (_error) {
    return false
  }
}

async function writeChemicalClipboardPayload(payload) {
  const cdxml = normalizedClipboardText(payload?.cdxml)
  const cdx = normalizedClipboardText(payload?.cdx)
  const molfile = normalizedClipboardText(payload?.molfile)
  const ket = normalizedClipboardText(payload?.ket)
  const text = normalizedClipboardText(payload?.text) || cdxml || molfile || ket || cdx
  const entries = text ? [{ format: "text/plain", buffer: Buffer.from(text, "utf8") }] : []
  const formatsByKind = process.platform === "darwin" ? macChemicalClipboardWriteFormats : chemicalClipboardWriteFormats
  for (const [kind, value] of Object.entries({ cdxml, molfile, ket, cdx })) {
    if (!value) continue
    const buffer = kind === "cdx"
      ? cdxBufferFromClipboardText(value) || Buffer.from(value, "utf8")
      : Buffer.from(value, "utf8")
    for (const format of formatsByKind[kind]) {
      entries.push({ format, buffer })
    }
  }
  if (entries.length === 0) throw new Error("There is no structure to copy.")

  if (process.platform === "darwin") {
    // Electron's separate writes replace the macOS pasteboard instead of adding formats.
    const write = pendingMacClipboardWrite.then(() => writeMacChemicalClipboard(entries))
    pendingMacClipboardWrite = write.catch(() => {})
    await write
  } else {
    clipboard.clear("clipboard")
    for (const { format, buffer } of entries) {
      if (format === "text/plain") clipboard.writeText(text, "clipboard")
      else clipboard.writeBuffer(format, buffer, "clipboard")
    }
  }
  return entries.map(({ format }) => format)
}

function writeMacChemicalClipboard(entries) {
  return new Promise((resolve, reject) => {
    const child = execFile("/usr/bin/osascript", ["-l", "JavaScript", "-e", macClipboardWriterScript], {
      timeout: 5000,
      maxBuffer: 64 * 1024,
    }, (error, _stdout, stderr) => {
      if (error) reject(new Error(stderr?.trim() || error.message))
      else resolve()
    })
    child.stdin.on("error", () => {})
    child.stdin.end(JSON.stringify(entries.map(({ format, buffer }) => ({
      format: format === "text/plain" ? "public.utf8-plain-text" : format,
      data: buffer.toString("base64"),
    }))))
  })
}

function normalizedClipboardText(value) {
  // A Molfile's blank first line is its title, not whitespace to remove.
  return typeof value === "string" && value.trim() ? clampClipboardText(value) : ""
}

function cdxBufferFromClipboardText(value) {
  if (!value) return null
  const compact = value.replace(/\s+/g, "")
  if (!/^[a-z0-9+/]+={0,2}$/i.test(compact) || compact.length < 16) return null
  try {
    const buffer = Buffer.from(compact, "base64")
    return buffer.length > 0 ? buffer : null
  } catch (_error) {
    return null
  }
}

function installRuntimeSmokeExit(window) {
  const deadline = Date.now() + runtimeSmokeTimeoutMs
  const timeout = setTimeout(() => {
    console.error(`RXNCANVAS_DESKTOP_RUNTIME_SMOKE_FAILED: runtime smoke did not complete within ${runtimeSmokeTimeoutMs}ms`)
    app.exit(1)
  }, runtimeSmokeTimeoutMs)

  const finish = (code, message) => {
    clearTimeout(timeout)
    if (message) {
      const writer = code === 0 ? console.log : console.error
      writer(message)
    }
    app.exit(code)
  }

  window.webContents.once("did-fail-load", (_event, errorCode, errorDescription, validatedUrl) => {
    finish(1, `RXNCANVAS_DESKTOP_RUNTIME_SMOKE_FAILED: ${errorCode} ${errorDescription} ${validatedUrl}`)
  })

  window.webContents.once("did-finish-load", async () => {
    try {
      const directory = await fs.mkdtemp(path.join(app.getPath("temp"), "rxncanvas-runtime-source-"))
      let sourceParse
      try {
        const sourcePath = path.join(directory, "runtime-smoke.xyz")
        await fs.writeFile(sourcePath, "2\nenergy=-1.0 hartree\nH 0 0 0\nH 0 0 0.74\n")
        const response = await runEngineRequest({
          command: "import.preview",
          files: [{ name: "runtime-smoke.xyz", sourcePath }],
        }, { timeoutMs: Math.max(1, deadline - Date.now()) })
        sourceParse = response.ok ? response.data?.files?.[0]?.parse : null
        if (!sourceParse?.parsed || sourceParse.parseScope !== "full-file") {
          throw new Error(`desktop runtime full-file parsing smoke failed: ${JSON.stringify(response.error || sourceParse)}`)
        }
      } finally {
        await fs.rm(directory, { recursive: true, force: true })
      }
      const result = await window.webContents.executeJavaScript(`
        new Promise((resolve, reject) => {
          const rendererDeadline = ${JSON.stringify(deadline)}
          const startupRestoreSmoke = ${JSON.stringify(runtimeStartupRestoreSmoke)}
          const forbiddenRuntimeUiTerms = [
            "Computer Profile",
            "Objects",
            "Object Registry",
            "Apply correction",
            "Compute",
            "Profile",
            "Search flows",
            "Preferences",
            "More canvas actions",
            "Add Node",
            "local-http",
            "Python bridge",
            "ShellClient",
          ]
          const poll = async () => {
            const text = document.body?.innerText || ""
            const hasWorkbench = Boolean(document.querySelector(".app-shell"))
              && Boolean(document.querySelector(".project-rail"))
              && Boolean(document.querySelector(".window-toolbar"))
            if (hasWorkbench) {
              try {
                const lowerText = text.toLowerCase()
                const forbiddenHits = forbiddenRuntimeUiTerms.filter((term) => lowerText.includes(term.toLowerCase()))
                if (forbiddenHits.length > 0) {
                  reject(new Error("desktop renderer exposed inactive UI: " + forbiddenHits.join(", ")))
                  return
                }
                if (startupRestoreSmoke) {
                  const stillShowingDemoProjects = ["Diels-Alder Study", "Nickel catalysis", "Ir screening"]
                    .filter((label) => text.includes(label))
                  if (!text.includes("Startup Restore Smoke") || !text.includes("Older Restore Smoke") || stillShowingDemoProjects.length > 0) {
                    if (Date.now() <= rendererDeadline) {
                      window.setTimeout(poll, 100)
                      return
                    }
                    reject(new Error("desktop renderer did not restore all recent workspaces without demo projects"))
                    return
                  }
                }
                if (startupRestoreSmoke) {
                  if (!document.querySelector(".inspector-panel .node-inspector-stack")) {
                    throw new Error("restored workspace must expose the inspector")
                  }
                } else {
                  const welcome = document.querySelector(".project-welcome")
                  if (!welcome?.textContent.includes("New project") || !welcome.textContent.includes("Open project")
                    || document.querySelector(".reaction-node, .project-rail-item, .project-file-card")) {
                    throw new Error("first launch must show project guidance without sample data")
                  }
                }
                const desktop = window.rxncanvasDesktop
                if (!desktop?.getEngineStatus || !desktop?.registerImportCandidates || !desktop?.createProject || !desktop?.autosaveProjectPackage || !desktop?.onMenuExport) {
                  reject(new Error("desktop preload engine API is unavailable"))
                  return
                }
                const status = await desktop.getEngineStatus()
                if (!status?.ok || !status.data?.capabilities?.includes("import.register_all")) {
                  throw new Error("desktop engine status smoke failed: " + JSON.stringify(status))
                }
                const cclib = status.data.dependencies?.cclib
                if (status.data.runtime !== "bundled-python" || cclib?.available !== true) {
                  reject(new Error("desktop packaged runtime must use bundled Python engine with cclib"))
                  return
                }
                const registered = await desktop.registerImportCandidates({
                  mode: "all",
                  files: [{
                    id: "runtime-smoke-log",
                    name: "runtime-smoke.xyz",
                    size: 48,
                    preview: "",
                    parse: ${JSON.stringify(sourceParse)},
                  }],
                })
                if (!registered?.ok || registered.data?.registeredObjects?.[0]?.parserId !== "xyz-text-full-file") {
                  reject(new Error("desktop engine registration smoke failed"))
                  return
                }
                const autosaved = await desktop.autosaveProjectPackage({
                  defaultName: "runtime-smoke.rxncanvas",
                  content: JSON.stringify({
                    schemaVersion: 2,
                    packageKind: "rxncanvas-project",
                    project: { id: "runtime-smoke", label: "Runtime Smoke", meta: "open" },
                    files: [{
                      id: "runtime-smoke-log",
                      name: "runtime-smoke.log",
                      kind: "Gaussian",
                      size: 31,
                      status: "parsed",
                      preview: "SCF Done: E(RwB97XD) = -100.0",
                    }],
                    canvases: [{
                      id: "canvas-1",
                      label: "画布 1",
                      nodes: [],
                      edges: [],
                      barriers: [],
                      viewport: { x: 0, y: 0, zoom: 1 },
                      selectedNodeIds: [],
                      selectedEdgeIds: [],
                      selectedBarrierIds: [],
                    }],
                    activeCanvasId: "canvas-1",
                    importLedger: { schemaVersion: 1, entries: [] },
                    savedAt: "2026-06-17T00:00:00.000Z",
                  }),
                })
                if (!autosaved?.canceled) {
                  reject(new Error("desktop autosave must be disabled by default"))
                  return
                }
                resolve({
                  engineVersion: status.data.engineVersion,
                  runtime: status.data.runtime || "python",
                  cclibVersion: cclib.version || "unknown",
                })
              } catch (error) {
                reject(error)
              }
              return
            }
            if (Date.now() > rendererDeadline) {
              const root = document.querySelector("#root")
              const diagnostic = [
                "readyState=" + document.readyState,
                "rootChildren=" + (root?.children.length ?? -1),
                "rootHtml=" + (root?.innerHTML || "").slice(0, 240).replace(/\\s+/g, " "),
                "bodyText=" + text.slice(0, 240).replace(/\\s+/g, " "),
              ].join("; ")
              reject(new Error("renderer loaded without the RxnCanvas workbench (" + diagnostic + ")"))
              return
            }
            window.setTimeout(poll, 100)
          }
          poll()
        })
      `)
      const exportItem = Menu.getApplicationMenu()?.getMenuItemById("export")
      const exportFormats = exportItem?.submenu?.items.map((item) => item.label).join("|")
      if (exportItem?.label !== "Export" || exportFormats !== "PNG|XLSX|CDXML") {
        throw new Error("File > Export must expose native PNG, XLSX, CDXML submenu items")
      }
      finish(0, `RXNCANVAS_DESKTOP_RUNTIME_SMOKE_OK ${result.engineVersion} ${result.runtime} cclib=${result.cclibVersion}`)
    } catch (error) {
      finish(1, `RXNCANVAS_DESKTOP_RUNTIME_SMOKE_FAILED: ${error instanceof Error ? error.message : String(error)}`)
    }
  })
}

function desktopWindowIconPath() {
  return path.join(__dirname, "..", "build", process.platform === "win32" ? "icon.ico" : "icon.png")
}

function installApplicationMenu() {
  const isMac = process.platform === "darwin"
  const template = [
    ...(isMac ? [{
      label: app.name,
      submenu: [
        { role: "about" },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    }] : []),
    {
      label: "File",
      submenu: [
        {
          label: "Import Files",
          accelerator: "CmdOrCtrl+Shift+I",
          click: (item, focusedWindow) => {
            if (focusedWindow) focusedWindow.webContents.send("rxncanvas:menu-import-files")
          },
        },
        {
          label: "Open Project…",
          accelerator: "CmdOrCtrl+O",
          click: (item, focusedWindow) => {
            if (focusedWindow) focusedWindow.webContents.send("rxncanvas:menu-open-project")
          },
        },
        {
          label: "Open Recent",
          submenu: recentProjectsMenuItems(),
        },
        {
          label: "Save",
          accelerator: "CmdOrCtrl+S",
          click: (item, focusedWindow) => {
            if (focusedWindow) focusedWindow.webContents.send("rxncanvas:menu-save-project")
          },
        },
        {
          label: "Save As…",
          accelerator: "CmdOrCtrl+Shift+S",
          click: (_item, focusedWindow) => focusedWindow?.webContents.send("rxncanvas:menu-save-project-as"),
        },
        {
          id: "export",
          label: "Export",
          submenu: ["png", "xlsx", "cdxml"].map((format) => ({
            id: `export-${format}`,
            label: format.toUpperCase(),
            click: (_item, focusedWindow) => focusedWindow?.webContents.send("rxncanvas:menu-export", format),
          })),
        },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "View",
      submenu: [
        ...(devServerUrl ? [
          { role: "reload" },
          { role: "forceReload" },
          { role: "toggleDevTools" },
          { type: "separator" },
        ] : []),
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Window",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        ...(isMac ? [
          { type: "separator" },
          { role: "front" },
        ] : [
          { role: "close" },
        ]),
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "About RxnCanvas",
          click: () => {
            void dialog.showMessageBox({
              type: "info",
              title: "About RxnCanvas",
              message: `RxnCanvas ${app.getVersion()}`,
              detail: [
                "Local-first reaction pathway workbench for computational chemistry results.",
                "Save complete projects as portable .rxncanvas files.",
                `Application data: ${app.getPath("userData")}`,
                "Support and security contact are not configured for this unpublished build.",
              ].join("\n"),
              buttons: ["OK"],
            })
          },
        },
      ],
    },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function recentProjectsMenuItems() {
  if (recentProjectPaths.length === 0) {
    return [{ label: "No Recent Projects", enabled: false }]
  }

  return [
    ...recentProjectPaths.map((filePath) => ({
      label: recentProjectLabel(filePath),
      toolTip: filePath,
      click: (_item, focusedWindow) => {
        void openRecentProject(filePath, focusedWindow)
      },
    })),
    { type: "separator" },
    {
      label: "Clear Recent Projects",
      click: () => {
        void clearRecentProjects()
      },
    },
  ]
}

async function rememberRecentProject(filePath, options = {}) {
  const state = recordRecentProjectState({ projectPaths: recentProjectPaths, activeProjectPath }, filePath, options)
  recentProjectPaths = state.projectPaths
  activeProjectPath = state.activeProjectPath
  await persistRecentProjects()
  installApplicationMenu()
}

async function forgetRecentProject(filePath) {
  const state = removeRecentProjectState({ projectPaths: recentProjectPaths, activeProjectPath }, filePath)
  recentProjectPaths = state.projectPaths
  activeProjectPath = state.activeProjectPath
  await persistRecentProjects()
  installApplicationMenu()
}

async function clearRecentProjects() {
  recentProjectPaths = []
  activeProjectPath = null
  await persistRecentProjects()
  installApplicationMenu()
}

function persistRecentProjects() {
  if (!recentProjectsStorePath) return Promise.resolve()
  const requestedState = {
    projectPaths: [...recentProjectPaths],
    activeProjectPath,
  }
  recentProjectsPersistence = recentProjectsPersistence
    .catch(() => undefined)
    .then(async () => {
      const state = await saveRecentProjectsState(recentProjectsStorePath, requestedState)
      const currentState = {
        projectPaths: recentProjectPaths,
        activeProjectPath,
      }
      if (recentProjectStatesEqual(currentState, requestedState)) {
        recentProjectPaths = state.projectPaths
        activeProjectPath = state.activeProjectPath
      }
    })
  return recentProjectsPersistence
}

function recentProjectStatesEqual(left, right) {
  return left.activeProjectPath === right.activeProjectPath
    && left.projectPaths.length === right.projectPaths.length
    && left.projectPaths.every((projectPath, index) => projectPath === right.projectPaths[index])
}

async function openRecentProject(filePath, focusedWindow) {
  try {
    const projectPackage = await readProjectPackageWithValidation(filePath)
    await rememberRecentProject(filePath)
    activateProjectDirectory(projectPackage.content, projectPackage.projectDirectory)
    const targetWindow = focusedWindow ?? BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    if (targetWindow) {
      targetWindow.webContents.send("rxncanvas:open-project-content", {
        filePath,
        alreadyOpen: projectPackage.alreadyOpen,
        projectDirectory: projectPackage.projectDirectory,
        content: projectPackage.content,
        validation: projectPackage.validation,
        source: "recent",
      })
    }
  } catch (error) {
    await forgetRecentProject(filePath)
    await dialog.showMessageBox({
      type: "error",
      message: "Could not open recent RxnCanvas project",
      detail: error instanceof Error ? error.message : String(error),
    })
  }
}

ipcMain.handle("rxncanvas:get-window-state", async (event) => {
  const window = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  return window ? windowStatePayload(window) : { isFullScreen: false, isMaximized: false }
})

ipcMain.handle("rxncanvas:choose-files", async () => {
  const result = await dialog.showOpenDialog({
    title: "Import calculation files",
    properties: ["openFile", "multiSelections"],
    filters: [
      { name: "Calculation outputs", extensions: ["log", "out", "xyz", "extxyz", "csv", "txt"] },
      { name: "All files", extensions: ["*"] },
    ],
  })

  if (result.canceled) {
    return { canceled: true, files: [] }
  }

  const files = await Promise.all(result.filePaths.map(readDesktopSourceFile))
  return {
    canceled: false,
    files,
  }
})

ipcMain.handle("rxncanvas:show-import-issues", async (event, payload) => {
  const issue = buildImportIssueDialog(payload)
  if (!issue) return { ok: true, shown: false }
  const window = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getFocusedWindow()
  const result = window
    ? await dialog.showMessageBox(window, issue.options)
    : await dialog.showMessageBox(issue.options)
  if (result.response === 1) clipboard.writeText(issue.fullDetail)
  return { ok: true, shown: true }
})

ipcMain.handle("rxncanvas:import-source-files", (_event, payload) => {
  const projectId = payload?.projectId
  const operation = importProjectSourceFiles(payload)
  let jobs = projectImportJobs.get(projectId)
  if (!jobs) { jobs = new Set(); projectImportJobs.set(projectId, jobs) }
  jobs.add(operation)
  const clear = () => {
    jobs.delete(operation)
    if (jobs.size === 0) projectImportJobs.delete(projectId)
  }
  void operation.then(clear, clear)
  return operation
})

async function importProjectSourceFiles(payload) {
  let files = Array.isArray(payload?.files)
    ? payload.files.map(importSourceFilePayload).filter(Boolean)
    : []
  if (files.length === 0) {
    return invalidEngineInput("Source import requires at least one file.")
  }

  const projectId = typeof payload?.projectId === "string" && payload.projectId ? payload.projectId : null
  let projectDirectory = projectId ? projectDirectoriesById.get(projectId) : currentProjectDirectory
  if (!projectDirectory && projectId) {
    projectDirectory = await projectDirectoryFromActiveProjectPayload(projectId, payload)
  }
  if (projectDirectory) {
    files = files.map((file) => {
      if (file.storedPath) return file
      const storedPath = projectStoredPathForSourcePath(projectDirectory, file.sourcePath)
      return storedPath ? { ...file, storedPath } : file
    })
  }
  const warnings = []
  if (!projectDirectory) {
    warnings.push({
      code: "project_folder_required",
      message: "No project folder is bound, so imported sources could not be copied into sources/ before parsing.",
    })
  }
  const referencedStoredPaths = importReferencedStoredPaths(payload)
  const importRequests = registerSourceImportRequests(projectDirectory, projectId, files)

  const previewFiles = files.map(importSourceFileForPreview)
  const parseTargets = previewFiles.filter((file) => !file.error)
  if (parseTargets.length === 0) {
    return {
      ok: true,
      data: {
        files: previewFiles.map(importSourceFileRendererPayload),
      },
      ...(warnings.length > 0 ? { warnings } : {}),
    }
  }

  const preview = await runEngineRequest({
    command: "import.preview",
    files: parseTargets.map((file) => ({
      name: file.name,
      size: file.size,
      preview: file.preview,
      ...(file.parseSourcePath ? { sourcePath: file.parseSourcePath } : {}),
    })),
  }, { timeoutMs: 60000 })

  if (!preview.ok || !Array.isArray(preview.data?.files)) {
    return {
      ok: true,
      data: {
        files: previewFiles.map(importSourceFileRendererPayload),
      },
      warnings: [
        ...warnings,
        {
          code: preview.error?.code || "import_preview_failed",
          message: preview.error?.message || "The local parser did not return import preview data.",
        },
      ],
    }
  }

  return {
    ok: true,
    data: {
      files: await parsedImportSourceFilePayloads({
        files: previewFiles,
        parseTargets,
        previewFiles: preview.data.files,
        projectDirectory,
        importRequests,
        referencedStoredPaths,
      }),
    },
    ...(warnings.length > 0 ? { warnings } : {}),
  }
}

async function parsedImportSourceFilePayloads({
  files,
  parseTargets,
  previewFiles,
  projectDirectory,
  importRequests,
  referencedStoredPaths,
}) {
  const usedStoredPaths = new Set()
  const parseResultsByFile = new Map()
  parseTargets.forEach((file, index) => {
    parseResultsByFile.set(file.id, previewFiles[index] ?? null)
  })

  return Promise.all(files.map(async (file, index) => {
    if (file.error) return importSourceFileRendererPayload(file)
    const previewFile = parseResultsByFile.get(file.id)
    const parse = previewFile?.parse
    const rejection = desktopImportParseRejection(parse)
    if (rejection) {
      return {
        ...importSourceFileRendererPayload(file),
        parse,
        error: rejection,
      }
    }
    if (!projectDirectory) {
      return {
        ...importSourceFileRendererPayload(file),
        parse,
      }
    }

    const importRequest = importRequests[index]
    if (!isLatestSourceImportRequest(importRequest)) {
      return supersededImportSourceFilePayload(file, parse)
    }

    try {
      const materialized = await materializeImportSourceFile(projectDirectory, file, index, {
        usedStoredPaths,
        referencedStoredPaths,
        shouldCommit: () => isLatestSourceImportRequest(importRequest),
      })
      return {
        ...importSourceFileRendererPayload(materialized),
        parseChecksum: materialized.checksum,
        parse,
      }
    } catch (error) {
      if (error?.code === "source_import_superseded") {
        return supersededImportSourceFilePayload(file, parse)
      }
      return {
        ...importSourceFileRendererPayload(file),
        parse,
        error: {
          code: "source_materialize_failed",
          message: error instanceof Error ? error.message : String(error),
        },
      }
    }
  }))
}

function registerSourceImportRequests(projectDirectory, projectId, files) {
  const projectKey = projectDirectory ? path.resolve(projectDirectory) : (projectId || "unbound-project")
  return files.map((file, index) => {
    const key = `${projectKey}\0${file.name.trim().toLowerCase()}`
    if (projectDirectory && !file.storedPath) {
      file.storedPath = defaultImportStoredPathForFile(file, index)
    }
    sourceImportGeneration += 1
    const request = { key, generation: sourceImportGeneration }
    latestSourceImportGenerationByKey.set(key, request.generation)
    return request
  })
}

function isLatestSourceImportRequest(request) {
  return Boolean(request && latestSourceImportGenerationByKey.get(request.key) === request.generation)
}

function supersededImportSourceFilePayload(file, parse) {
  return {
    ...importSourceFileRendererPayload(file),
    parse,
    error: {
      code: "source_import_superseded",
      message: "A newer import of the same source file replaced this request.",
    },
  }
}

function desktopImportParseRejection(parse) {
  if (!parse) {
    return {
      code: "import_preview_failed",
      message: "The local parser did not return parsed source data.",
    }
  }
  const warnings = Array.isArray(parse.warnings) ? parse.warnings : []
  const rejectedWarning = warnings.find((warning) => desktopImportRejectedWarningCodes.has(warning?.code))
  if (rejectedWarning) {
    return {
      code: rejectedWarning.code || "import_preview_failed",
      message: rejectedWarning.message || "This source could not be imported.",
    }
  }
  if (parse.terminationStatus === "error") {
    return {
      code: "calculation_error_termination",
      message: parse.terminationLabel && parse.terminationLabel !== "error"
        ? `Calculation ended with ${parse.terminationLabel}.`
        : "Calculation output ended with error termination.",
    }
  }
  if (parse.terminationStatus === "running") {
    return {
      code: "calculation_incomplete",
      message: "Calculation output is incomplete or still running.",
    }
  }
  if (parse.parsed !== true) {
    const warning = warnings.find((item) => !sourceParsePendingWarningCodes.has(item?.code)) ?? warnings[0]
    return {
      code: warning?.code || "import_preview_failed",
      message: warning?.message || "The local parser did not return parsed source data.",
    }
  }
  return null
}

function importReferencedStoredPaths(payload) {
  return Array.isArray(payload?.referencedStoredPaths)
    ? payload.referencedStoredPaths.filter((storedPath) => typeof storedPath === "string" && isSafeProjectRelativePath(storedPath))
    : []
}

ipcMain.handle("rxncanvas:register-import-candidates", async (_event, payload) => {
  const mode = payload?.mode === "all" ? "all" : "selected"
  const files = Array.isArray(payload?.files)
    ? payload.files.map(registerFilePayload).filter(Boolean)
    : []
  if (files.length === 0) {
    return invalidEngineInput("Import registration requires at least one file.")
  }

  const request = {
    command: mode === "all" ? "import.register_all" : "import.register_selection",
    files,
  }
  if (mode === "selected") {
    const selections = Array.isArray(payload?.selections)
      ? payload.selections.map(registerSelectionPayload).filter(Boolean)
      : []
    if (selections.length === 0) {
      return invalidEngineInput("Import registration requires at least one selection.")
    }
    request.selections = selections
  }

  return runEngineRequest(request)
})

ipcMain.handle("rxncanvas:parse-source-preview", async (_event, payload) => {
  const projectId = typeof payload?.projectId === "string" ? payload.projectId : null
  const projectDirectory = projectId ? projectDirectoriesById.get(projectId) : currentProjectDirectory
  const candidates = []
  const storedPath = typeof payload?.storedPath === "string" ? payload.storedPath : null
  if (projectDirectory && storedPath && isSafeProjectRelativePath(storedPath)) {
    candidates.push(path.join(projectDirectory, storedPath))
  }
  const sourcePath = typeof payload?.sourcePath === "string" ? payload.sourcePath : null
  if (sourcePath && path.isAbsolute(sourcePath)) candidates.push(sourcePath)
  const sourceFilePath = candidates[0] ?? null
  const response = await runEngineRequest({
    command: "import.preview",
    files: [{
      name: typeof payload?.name === "string" && payload.name ? payload.name : (sourceFilePath ? path.basename(sourceFilePath) : "source"),
      size: Number.isFinite(payload?.size) ? payload.size : 0,
      preview: typeof payload?.preview === "string" ? payload.preview : "",
      ...(sourceFilePath ? { sourcePath: sourceFilePath } : {}),
    }],
  }, { timeoutMs: 20000 })
  if (!response.ok) return response
  const parse = response.data?.files?.[0]?.parse ?? null
  const metadata = sourceFilePath
    ? await sourceFileDiskMetadata(sourceFilePath).catch(() => null)
    : null
  return {
    ok: true,
    data: {
      parse,
      ...(metadata ? { ...metadata, parseChecksum: metadata.checksum } : {}),
    },
  }
})

ipcMain.handle("rxncanvas:perceive-structure", (_event, payload) => runEngineRequest({
  command: "structure.perceive",
  atoms: payload?.atoms,
  charge: payload?.charge,
  spinMultiplicity: payload?.spinMultiplicity,
  vibrationMode: payload?.vibrationMode,
}, { timeoutMs: 20000 }))

ipcMain.handle("rxncanvas:inspect-project-source-files", async (_event, payload) => {
  const projectId = typeof payload?.projectId === "string" ? payload.projectId : null
  let projectDirectory = projectId ? projectDirectoriesById.get(projectId) : currentProjectDirectory
  if (!projectDirectory && projectId) {
    projectDirectory = await projectDirectoryFromActiveProjectPayload(projectId, payload)
  }
  if (!projectDirectory) {
    return invalidEngineInput("Project source inspection requires an open project folder.")
  }

  const files = Array.isArray(payload?.files) ? payload.files : []
  const inspected = await Promise.all(files.map(async (file) => {
    const id = typeof file?.id === "string" ? file.id : null
    const storedPath = typeof file?.storedPath === "string" ? file.storedPath : null
    if (!id || !storedPath || !isSafeProjectRelativePath(storedPath)) return null
    try {
      const metadata = await sourceFileDiskMetadata(path.join(projectDirectory, storedPath))
      return { id, storedPath, ...metadata }
    } catch (error) {
      return {
        id,
        storedPath,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }))

  return {
    ok: true,
    data: {
      files: inspected.filter(Boolean),
    },
  }
})

function importSourceFilePayload(file) {
  if (!file || typeof file !== "object") return null
  const id = typeof file.id === "string" && file.id ? file.id : null
  const name = typeof file.name === "string" && file.name ? file.name : null
  if (!id || !name) return null
  const size = Number.isFinite(file.size) ? file.size : 0
  const preview = typeof file.preview === "string" ? file.preview : ""
  const sourcePath = typeof file.sourcePath === "string" && path.isAbsolute(file.sourcePath) ? file.sourcePath : undefined
  const storedPath = typeof file.storedPath === "string" && isSafeProjectRelativePath(file.storedPath) ? file.storedPath : undefined
  return {
    id,
    name,
    size,
    preview,
    ...(sourcePath ? { sourcePath } : {}),
    ...(storedPath ? { storedPath } : {}),
  }
}

function importSourceFileForPreview(file) {
  const sourcePath = typeof file.sourcePath === "string" && path.isAbsolute(file.sourcePath) ? file.sourcePath : null
  return {
    id: file.id,
    name: file.name,
    size: Number.isFinite(file.size) ? file.size : 0,
    preview: typeof file.preview === "string" ? file.preview : "",
    ...(typeof file.storedPath === "string" ? { storedPath: file.storedPath } : {}),
    ...(sourcePath ? { sourcePath, parseSourcePath: sourcePath } : {}),
  }
}

function importSourceFileRendererPayload(file) {
  const {
    parseSourcePath: _parseSourcePath,
    ...rest
  } = file
  if (rest.storedPath) delete rest.sourcePath
  return rest
}

function registerFilePayload(file) {
  if (!file || typeof file !== "object") return null
  const id = typeof file.id === "string" && file.id ? file.id : null
  const name = typeof file.name === "string" && file.name ? file.name : null
  if (!id || !name) return null
  return {
    id,
    name,
    size: Number.isFinite(file.size) ? file.size : 0,
    preview: typeof file.preview === "string" ? file.preview : "",
    ...(typeof file.sourcePath === "string" && file.sourcePath ? { sourcePath: file.sourcePath } : {}),
    ...(typeof file.storedPath === "string" && file.storedPath ? { storedPath: file.storedPath } : {}),
    ...(typeof file.checksum === "string" && file.checksum ? { checksum: file.checksum } : {}),
    ...(file.parse && typeof file.parse === "object" ? { parse: file.parse } : {}),
  }
}

function registerSelectionPayload(selection) {
  if (!selection || typeof selection !== "object") return null
  const fileId = typeof selection.fileId === "string" && selection.fileId ? selection.fileId : null
  const objectIndices = Array.isArray(selection.objectIndices)
    ? selection.objectIndices.filter((index) => Number.isInteger(index))
    : []
  if (!fileId || objectIndices.length === 0) return null
  return { fileId, objectIndices }
}

function invalidEngineInput(message) {
  return {
    ok: false,
    error: {
      code: "invalid_input",
      message,
    },
  }
}

function reportArtifactFilterName(extension) {
  switch (extension) {
    case "png":
      return "PNG Image"
    case "xlsx":
      return "Excel Workbook"
    case "cdxml":
      return "ChemDraw CDXML"
    default:
      return "Export File"
  }
}

ipcMain.handle("rxncanvas:save-report-artifact", async (_event, payload) => {
  const requestedDefaultName = typeof payload?.defaultName === "string" && payload.defaultName.trim()
    ? payload.defaultName
    : "rxncanvas-export"
  const defaultName = path.basename(requestedDefaultName)
  const encoding = payload?.encoding === "base64" ? "base64" : "utf8"
  const content = typeof payload?.content === "string" ? payload.content : ""
  const extension = path.extname(defaultName).replace(".", "") || "*"
  const defaultPath = path.join(app.getPath("documents"), defaultName)

  const result = await dialog.showSaveDialog({
    title: "Export RxnCanvas file",
    buttonLabel: "Export",
    defaultPath,
    filters: [
      { name: reportArtifactFilterName(extension), extensions: [extension] },
      { name: "All files", extensions: ["*"] },
    ],
  })

  if (result.canceled || !result.filePath) {
    return { canceled: true }
  }

  if (encoding === "base64") {
    await fs.writeFile(result.filePath, Buffer.from(content, "base64"))
  } else {
    await fs.writeFile(result.filePath, content, "utf8")
  }
  return { canceled: false, filePath: result.filePath }
})

ipcMain.handle("rxncanvas:open-project-package", async () => {
  const documents = projectDocuments
  const result = await dialog.showOpenDialog({
    title: "Open RxnCanvas project",
    buttonLabel: "Open Project",
    defaultPath: app.getPath("documents"),
    properties: ["openFile"],
    filters: [{ name: "RxnCanvas project", extensions: ["rxncanvas"] }],
  })
  if (result.canceled || !result.filePaths[0]) return { canceled: true }
  const filePath = result.filePaths[0]
  if (documents !== projectDocuments) return { canceled: true }
  const opened = await readProjectPackageWithValidation(filePath, documents)
  if (documents !== projectDocuments) return { canceled: true }
  activateProjectDirectory(opened.content, opened.projectDirectory)
  await rememberRecentProject(filePath)
  return { ...opened, canceled: false, filePath }
})

ipcMain.handle("rxncanvas:get-startup-project-content", async () => {
  if (startupProjectRestoreConsumed) return { canceled: true }
  if (!startupProjectRestorePromise) return { canceled: true }
  startupProjectRestoreConsumed = true
  const restore = startupProjectRestorePromise
  const payloads = await restore
  if (restore !== startupProjectRestorePromise || !projectDocuments) return { canceled: true }
  if (!payloads || payloads.length === 0) return { canceled: true }
  return {
    canceled: false,
    projectContents: payloads,
  }
})

ipcMain.handle("rxncanvas:create-project", async (_event, payload) => {
  const created = await projectDocuments.create(payload.content)
  activateProjectDirectory(created.content, created.projectDirectory)
  return { ...created, canceled: false }
})

ipcMain.handle("rxncanvas:save-project-package", async (_event, payload) => {
  return saveProjectDocument(payload)
})

ipcMain.handle("rxncanvas:autosave-project-package", async (_event, payload) => {
  const preferences = await loadPreferences(userDataDirectory())
  if (!preferences.autosaveEnabled) return { canceled: true }
  return saveProjectDocument(payload, true)
})

async function saveProjectDocument(payload, automatic = false) {
  const documents = projectDocuments
  const content = typeof payload?.content === "string" ? payload.content : "{}"
  const identity = projectIdentityFromContent(content)
  const session = documents?.get(identity?.id)
  if (!session || session.closing) throw new Error("The project is no longer open.")
  const generation = projectLifecycleGeneration(identity.id)
  let targetPath
  if (payload?.saveAs || !session.filePath) {
    if (automatic) return { canceled: true }
    const result = await dialog.showSaveDialog({
      title: payload?.saveAs ? "Save Project As" : "Save Project",
      defaultPath: session.filePath ?? path.join(app.getPath("documents"), path.basename(payload?.defaultName || "Untitled.rxncanvas")),
      filters: [{ name: "RxnCanvas project", extensions: ["rxncanvas"] }],
    })
    if (result.canceled || !result.filePath) return { canceled: true }
    targetPath = result.filePath
  }
  if (documents !== projectDocuments || generation !== projectLifecycleGeneration(identity.id)) return { canceled: true }
  const saved = await documents.save(content, targetPath)
  if (saved.canceled) return saved
  if (documents === projectDocuments && generation === projectLifecycleGeneration(identity.id)) {
    await rememberRecentProject(saved.filePath, { active: currentProjectId === identity.id })
  }
  return saved
}

ipcMain.handle("rxncanvas:set-active-project", async (_event, payload) => {
  const projectId = payload?.projectId
  const session = projectDocuments.get(projectId)
  if (!session) return { ok: false }
  currentProjectId = projectId
  currentProjectDirectory = session.projectDirectory
  projectDirectoriesById.set(projectId, session.projectDirectory)
  if (session.filePath) await rememberRecentProject(session.filePath)
  return { ok: true, projectDirectory: session.projectDirectory }
})

ipcMain.handle("rxncanvas:forget-project", async (_event, payload) => {
  const documents = projectDocuments
  const projectId = payload?.projectId
  const session = documents?.get(projectId)
  if (!session) return { ok: true }
  session.closing = true
  try {
    invalidateProjectLifecycle(projectId)
    for (const key of latestSourceImportGenerationByKey.keys()) {
      if (key.startsWith(`${path.resolve(session.projectDirectory)}\0`)) latestSourceImportGenerationByKey.delete(key)
    }
    if (session.filePath) await forgetRecentProject(session.filePath)
    await Promise.allSettled(projectImportJobs.get(projectId) ?? [])
    await documents.forget(projectId)
  } catch (error) {
    if (documents === projectDocuments && documents.get(projectId) === session) session.closing = false
    throw error
  }
  if (documents !== projectDocuments) return { ok: true }
  projectDirectoriesById.delete(projectId)
  if (currentProjectId === projectId) {
    currentProjectId = null
    currentProjectDirectory = null
  }
  return { ok: true, projectDirectory: session.projectDirectory }
})

ipcMain.on("rxncanvas:document-edited", (event, edited) => {
  BrowserWindow.fromWebContents(event.sender)?.setDocumentEdited(Boolean(edited))
})

ipcMain.on("rxncanvas:close-handler-ready", (event) => {
  const window = BrowserWindow.fromWebContents(event.sender)
  if (!window) return
  closeReadyWindows.add(window)
  sendCloseRequest(window)
})

ipcMain.handle("rxncanvas:confirm-close", (event, approved) => {
  const window = BrowserWindow.fromWebContents(event.sender)
  if (!window) return
  closePendingWindows.delete(window)
  closeRequestSentWindows.delete(window)
  if (!approved) { quitRequested = false; return }
  closeApprovedWindows.add(window)
  if (quitRequested) app.quit()
  else window.close()
})

function sendCloseRequest(window) {
  if (!closePendingWindows.has(window) || !closeReadyWindows.has(window) || closeRequestSentWindows.has(window)) return
  closeRequestSentWindows.add(window)
  window.webContents.send("rxncanvas:request-close")
}

ipcMain.handle("rxncanvas:get-preferences", async () => {
  const preferences = await loadPreferences(userDataDirectory())
  nativeTheme.themeSource = preferences.appearance
  return { ok: true, preferences }
})

ipcMain.handle("rxncanvas:get-source-opener-apps", async () => resolveSourceOpenerApps({
  preferences: await loadPreferences(userDataDirectory()),
  platform: process.platform,
  getIconDataUrl: async (appPath) => {
    if (process.platform === "darwin" && appPath.endsWith(".app")) return macApplicationIconDataUrl(appPath)
    const icon = await app.getFileIcon(appPath, { size: "normal" })
    return icon.isEmpty() ? null : icon.toDataURL()
  },
}))

ipcMain.handle("rxncanvas:set-preferences", async (_event, patch) => {
  const preferences = await updatePreferences(patch && typeof patch === "object" ? patch : {})
  return { ok: true, preferences }
})

ipcMain.handle("rxncanvas:choose-external-app", async (_event, payload) => {
  const profile = payload?.profile === "gaussian" ? "gaussian" : "text"
  const selected = await chooseExternalApplication(profile)
  if (!selected) return { canceled: true }
  const preferences = await updatePreferences({
    sourceOpeners: {
      [profile]: selected,
    },
  })
  return { canceled: false, ...selected, preferences }
})

ipcMain.handle("rxncanvas:read-chemical-clipboard", () => {
  try {
    const formats = clipboard.availableFormats("clipboard")
    const text = clipboard.readText("clipboard")
    const html = clipboard.readHTML("clipboard")
    const payloads = chemicalClipboardPayloads(formats)
    const visibleFormats = [...new Set([...formats, ...payloads.map(({ format }) => format)])]
    return {
      ok: true,
      formats: visibleFormats,
      ...(text ? { text: clampClipboardText(text) } : {}),
      ...(html ? { html: clampClipboardText(html) } : {}),
      payloads,
    }
  } catch (error) {
    return {
      ok: false,
      formats: [],
      error: error instanceof Error ? error.message : "Could not read clipboard.",
    }
  }
})

ipcMain.handle("rxncanvas:write-chemical-clipboard", async (_event, payload) => {
  try {
    const formats = await writeChemicalClipboardPayload(payload && typeof payload === "object" ? payload : {})
    return {
      ok: true,
      formats,
    }
  } catch (error) {
    return {
      ok: false,
      formats: [],
      error: error instanceof Error ? error.message : "Could not write clipboard.",
    }
  }
})

ipcMain.handle("rxncanvas:open-source-file", async (_event, payload) => {
  const candidates = []
  const projectId = typeof payload?.projectId === "string" ? payload.projectId : null
  const projectDirectory = projectId ? projectDirectoriesById.get(projectId) : currentProjectDirectory
  const storedPath = typeof payload?.storedPath === "string" ? payload.storedPath : null
  if (projectDirectory && storedPath && isSafeProjectRelativePath(storedPath)) {
    candidates.push(path.join(projectDirectory, storedPath))
  }
  const sourcePath = typeof payload?.sourcePath === "string" ? payload.sourcePath : null
  if (sourcePath && path.isAbsolute(sourcePath)) candidates.push(sourcePath)

  for (const candidate of candidates) {
    const filePath = path.resolve(candidate)
    try {
      const stats = await fs.stat(filePath)
      if (!stats.isFile()) continue
      const profile = sourceOpenerProfile(payload)
      const preferences = await loadPreferences(userDataDirectory())
      let opener = await resolveOpenerApp({ profile, preferences, platform: process.platform })
      if (!opener) {
        const selected = await chooseExternalApplication(profile)
        if (!selected) return { ok: false, canceled: true, filePath, profile }
        await updatePreferences({ sourceOpeners: { [profile]: selected } })
        opener = selected
      }
      const result = await openFileWithApp({ appPath: opener.appPath, filePath, platform: process.platform })
      if (result.ok) return { ok: true, filePath, profile, appPath: opener.appPath }
      return { ok: false, filePath, profile, appPath: opener.appPath, error: result.error }
    } catch {
      // Try the next candidate.
    }
  }
  return { ok: false, error: "Raw source file is not available in the project folder." }
})

ipcMain.handle("rxncanvas:engine-status", async () => getEngineStatus(runtimeSmokeExit ? { timeoutMs: runtimeSmokeTimeoutMs } : {}))

async function readProjectPackageWithValidation(filePath, documents = projectDocuments) {
  recordPerformanceEvent("document-open-start")
  const opened = await documents.open(filePath)
  recordPerformanceEvent("document-extracted")
  const { projectDirectory } = opened
  const content = opened.content
  const validation = await validateProjectPackageContent(content, projectDirectory)
  recordPerformanceEvent("document-validated")
  return { ...opened, content, projectDirectory, validation }
}

async function validateProjectPackageContent(content, projectDirectory) {
  try {
    const response = await runEngineRequest({
      command: "project.validate",
      content,
      ...(projectDirectory ? { projectPath: projectDirectory } : {}),
    }, { timeoutMs: 5000 })
    return response.ok ? response.data : null
  } catch {
    return null
  }
}

async function readDesktopSourceFile(filePath) {
  const stats = await fs.stat(filePath)
  return {
    name: path.basename(filePath),
    size: stats.size,
    preview: "",
    sourcePath: filePath,
  }
}

function activateProjectDirectory(content, projectDirectory) {
  const identity = projectIdentityFromContent(content)
  currentProjectId = identity?.id ?? currentProjectId
  if (!projectDirectory) {
    currentProjectDirectory = null
    return
  }
  currentProjectDirectory = projectDirectory
  if (identity?.id) projectDirectoriesById.set(identity.id, projectDirectory)
}

function projectLifecycleGeneration(projectId) {
  return projectLifecycleGenerationById.get(projectId) ?? 0
}

function invalidateProjectLifecycle(projectId) {
  const nextGeneration = projectLifecycleGeneration(projectId) + 1
  projectLifecycleGenerationById.set(projectId, nextGeneration)
  return nextGeneration
}

async function projectDirectoryFromActiveProjectPayload(projectId, payload) {
  const projectPayload = await projectPayloadForProjectId(projectId, payload)
  if (!projectPayload) return null
  activateProjectDirectory(projectPayload.content, projectPayload.projectDirectory)
  return projectPayload.projectDirectory
}

async function projectPayloadForProjectId(projectId, payload) {
  const projectDirectory = typeof payload?.projectDirectory === "string" ? payload.projectDirectory : null
  if (!projectDirectory) return null
  const session = projectDocuments.get(projectId)
  if (!session || path.resolve(projectDirectory) !== session.projectDirectory) return null
  const content = await readProjectContent(session.projectDirectory)
  return { projectDirectory: session.projectDirectory, content }
}

function isSafeProjectRelativePath(projectPath) {
  if (typeof projectPath !== "string" || !projectPath) return false
  if (path.isAbsolute(projectPath)) return false
  return !projectPath.split(/[\\/]+/).includes("..")
}

function projectIdentityFromContent(content) {
  try {
    const value = JSON.parse(content)
    const project = value?.project
    if (!project || typeof project !== "object") return null
    const id = typeof project.id === "string" && project.id ? project.id : null
    const label = typeof project.label === "string" && project.label ? project.label : null
    if (!id && !label) return null
    return { id, label }
  } catch {
    return null
  }
}

function uniqueRuntimeProjectPaths(projectPaths) {
  const seen = new Set()
  const result = []
  for (const projectPath of projectPaths) {
    if (typeof projectPath !== "string" || !projectPath.trim()) continue
    const resolved = path.resolve(projectPath)
    const key = runtimeProjectComparisonKey(resolved)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(resolved)
  }
  return result
}

function runtimeProjectComparisonKey(projectPath) {
  return process.platform === "win32" ? path.resolve(projectPath).toLowerCase() : path.resolve(projectPath)
}

app.whenReady().then(async () => {
  recordPerformanceEvent("app-ready")
  app.setName("RxnCanvas")
  void getEngineStatus()
  recentProjectsStorePath = path.join(userDataDirectory(), "recent-projects.json")
  const [preferences, recentProjectState] = await Promise.all([
    loadPreferences(userDataDirectory()),
    loadRecentProjectsState(recentProjectsStorePath),
  ])
  nativeTheme.themeSource = preferences.appearance
  recentProjectPaths = recentProjectState.projectPaths
  activeProjectPath = recentProjectState.activeProjectPath
  installApplicationMenu()
  createMainWindow()

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on("before-quit", () => { quitRequested = true })
app.on("will-quit", () => { void shutdownEngineWorkers() })

app.on("window-all-closed", () => {
  if (devServerUrl || process.platform !== "darwin") app.quit()
})
