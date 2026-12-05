const { spawn } = require("node:child_process")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { ProjectDocuments } = require("./project-documents.cjs")
const { graphRows, diffRows, sourceRows } = require("../shared/project-rows.mjs")

const projectRoot = path.join(__dirname, "..")
const releaseDir = path.join(projectRoot, "release")
const timeoutMs = Number.parseInt(process.env.RXNCANVAS_DESKTOP_RUNTIME_SMOKE_TIMEOUT_MS || "90000", 10)
const appTimeoutMs = Math.max(15000, timeoutMs - 5000)

async function main() {
  const executablePath = findPackagedExecutable()
  if (!executablePath) {
    throw new Error("No packaged RxnCanvas app was found. Run desktop:pack or desktop:pack:win first.")
  }

  const firstRunProfile = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-first-run-"))
  let marker
  try {
    marker = await runPackagedApp(executablePath, { env: { RXNCANVAS_DESKTOP_USER_DATA_DIR: firstRunProfile } })
  } finally {
    fs.rmSync(firstRunProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  const startupMarker = await runStartupRestoreSmoke(executablePath)
  console.log(`RxnCanvas packaged runtime smoke passed: ${path.relative(projectRoot, executablePath)} (${marker}; ${startupMarker})`)
}

function findPackagedExecutable() {
  if (process.env.RXNCANVAS_DESKTOP_EXECUTABLE) return existingPath(process.env.RXNCANVAS_DESKTOP_EXECUTABLE)
  if (!fs.existsSync(releaseDir)) return null

  if (process.platform === "win32") {
    return existingPath(path.join(releaseDir, "win-unpacked", "RxnCanvas.exe"))
  }

  if (process.platform === "darwin") {
    const candidateDirs = fs.readdirSync(releaseDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(releaseDir, entry.name, "RxnCanvas.app", "Contents", "MacOS", "RxnCanvas"))
    return candidateDirs.find((candidate) => fs.existsSync(candidate)) ?? null
  }

  return existingPath(path.join(releaseDir, "linux-unpacked", "rxncanvas"))
}

function existingPath(filePath) {
  return fs.existsSync(filePath) ? filePath : null
}

function runPackagedApp(executablePath, options = {}) {
  return new Promise((resolve, reject) => {
    let settled = false
    let stdout = ""
    let stderr = ""
    const args = ["--rxncanvas-smoke-exit"]
    if (options.env?.RXNCANVAS_DESKTOP_USER_DATA_DIR) {
      args.push(`--user-data-dir=${options.env.RXNCANVAS_DESKTOP_USER_DATA_DIR}`)
    }
    const child = spawn(executablePath, args, {
      cwd: projectRoot,
      env: {
        ...process.env,
        RXNCANVAS_DESKTOP_SMOKE_TIMEOUT_MS: String(appTimeoutMs),
        ...(options.env || {}),
      },
      windowsHide: true,
    })

    const timer = setTimeout(() => {
      child.kill()
      finish(new Error(`Packaged app did not exit within ${timeoutMs}ms.\nstdout:\n${stdout}\nstderr:\n${stderr}`))
    }, timeoutMs)

    const finish = (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) {
        reject(error)
      } else {
        resolve(stdout.split(/\r?\n/).find((line) => line.includes("RXNCANVAS_DESKTOP_RUNTIME_SMOKE_OK"))?.trim() || "RXNCANVAS_DESKTOP_RUNTIME_SMOKE_OK")
      }
    }

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8")
    })
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8")
    })
    child.on("error", finish)
    child.on("close", (code) => {
      if (code !== 0 || !stdout.includes("RXNCANVAS_DESKTOP_RUNTIME_SMOKE_OK")) {
        finish(new Error(`Packaged app runtime smoke failed with exit code ${code}.\nstdout:\n${stdout}\nstderr:\n${stderr}`))
        return
      }
      finish(null)
    })
  })
}

async function runStartupRestoreSmoke(executablePath) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-startup-restore-"))
  try {
    const userDataDir = path.join(tempRoot, "user-data")
    const activeFile = await writeSmokeProject(tempRoot, {
      directoryName: "Startup Restore Smoke.rxncanvas",
      projectId: "startup-restore-smoke",
      projectLabel: "Startup Restore Smoke",
      fileId: "startup-restore-log",
      fileName: "startup-restore.log",
      nodeId: "startup-restore-node",
      nodeLabel: "Startup Restore TS",
      energy: -321,
    })
    const olderFile = await writeSmokeProject(tempRoot, {
      directoryName: "Older Restore Smoke.rxncanvas",
      projectId: "older-restore-smoke",
      projectLabel: "Older Restore Smoke",
      fileId: "older-restore-log",
      fileName: "older-restore.log",
      nodeId: "older-restore-node",
      nodeLabel: "Older Restore TS",
      energy: -123,
    })
    fs.mkdirSync(userDataDir, { recursive: true })
    fs.writeFileSync(path.join(userDataDir, "recent-projects.json"), `${JSON.stringify({
      version: 1,
      activeProjectPath: activeFile,
      projectPaths: [activeFile, olderFile],
    }, null, 2)}\n`, "utf8")

    return await runPackagedApp(executablePath, {
      env: {
        RXNCANVAS_DESKTOP_USER_DATA_DIR: userDataDir,
        RXNCANVAS_DESKTOP_SMOKE_STARTUP_RESTORE: "1",
      },
    })
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

async function writeSmokeProject(tempRoot, options) {
  const documents = new ProjectDocuments(path.join(tempRoot, options.projectId + "-session"))
  const rawPath = path.join(tempRoot, options.fileName)
  fs.writeFileSync(rawPath, `SCF Done: E(RwB97XD) = ${options.energy}.0\n`)
  const state = {
    schemaVersion: 2,
    packageKind: "rxncanvas-project",
    project: { id: options.projectId, label: options.projectLabel, meta: "open" },
    files: [{
      id: options.fileId,
      name: options.fileName,
      kind: "Gaussian",
      size: 31,
      status: "parsed",
      preview: `SCF Done: E(RwB97XD) = ${options.energy}.0`,
    }],
    canvases: [{
      id: "canvas-1",
      label: "画布 1",
      nodes: [{
        id: options.nodeId,
        label: options.nodeLabel,
        formula: "C2H4",
        kind: "transition",
        method: "wB97X-D",
        solvent: "SMD",
        energyGas: options.energy,
        energySolution: options.energy + 0.1,
        energyUnit: "hartree",
        sourceStatus: "parsed",
        sourceFileId: options.fileId,
        position: { x: 40, y: 64 },
      }],
      edges: [],
      barriers: [],
      viewport: { x: 0, y: 0, zoom: 1 },
      selectedNodeIds: [options.nodeId],
      selectedEdgeIds: [],
      selectedBarrierIds: [],
    }],
    activeCanvasId: "canvas-1",
    importLedger: { schemaVersion: 1, entries: [] },
    savedAt: "2026-06-17T00:00:00.000Z",
  }
  try {
    await documents.create(options.projectId, { tables: diffRows(undefined, graphRows(state)), sources: [], images: [] })
    const pending = await documents.request(options.projectId, "stageBytes", { filePath: rawPath })
    const file = { ...state.files[0], size: pending.size, checksum: pending.checksum }
    await documents.request(options.projectId, "stageRows", { token: pending.token, rows: sourceRows(file).rows })
    const target = path.join(tempRoot, options.directoryName)
    const saved = await documents.save(options.projectId, { tables: {}, sources: [{ id: file.id, sha256: pending.checksum.slice(7), position: 0 }], images: [] }, 0, target)
    if (saved.error) throw new Error(saved.error.message)
    return saved.filePath
  } finally { await documents.dispose() }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
