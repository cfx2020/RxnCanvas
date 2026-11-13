const { spawn } = require("node:child_process")
const fs = require("node:fs")
const path = require("node:path")
const { materializeEngineRuntime } = require("./engine-runtime.cjs")
const { recordPerformanceEvent } = require("./performance-log.cjs")

const defaultRepoRoot = path.resolve(__dirname, "..", "..")
const defaultTimeoutMs = 5000
const defaultStartupTimeoutMs = 60000
const maxWorkerCount = 3
const pendingRequests = []
const workers = new Set()

let dispatchScheduled = false
let materializedPackagedEngine = null
let shutdownPromise = null

function getEngineStatus(options = {}) {
  return runEngineRequest({ command: "engine.status" }, { timeoutMs: 20000, ...options })
}

async function runEngineRequest(request, options = {}) {
  return runPythonEngineRequest(request, options)
}

function runPythonEngineRequest(request, options = {}) {
  if (shutdownPromise) return Promise.resolve(engineUnavailableResponse("RxnCanvas local engine is shutting down."))
  const repoRoot = options.repoRoot || defaultRepoRoot
  const timeoutMs = options.timeoutMs || defaultTimeoutMs
  const startupTimeoutMs = options.startupTimeoutMs || defaultStartupTimeoutMs
  let payload
  let config
  try {
    payload = JSON.stringify(request)
    config = resolveWorkerConfig(repoRoot)
  } catch (error) {
    return Promise.resolve(engineUnavailableResponse(error.message))
  }

  return new Promise((resolve) => {
    pendingRequests.push({ command: request.command, config, payload, resolve, timeoutMs, startupTimeoutMs, timer: null })
    scheduleDispatch()
  })
}

function resolveWorkerConfig(repoRoot) {
  const [command, args] = resolveEngineCommand()
  const env = engineEnvironment(repoRoot)
  const environmentKey = Object.keys(env).sort().map((key) => `${key}=${env[key]}`).join("\n")
  return {
    command,
    args,
    cwd: repoRoot,
    env,
    key: JSON.stringify([command, args, repoRoot, environmentKey]),
  }
}

function scheduleDispatch() {
  if (dispatchScheduled || shutdownPromise) return
  dispatchScheduled = true
  queueMicrotask(() => {
    dispatchScheduled = false
    dispatchRequests()
  })
}

function dispatchRequests() {
  if (shutdownPromise) return
  while (pendingRequests.length > 0) {
    const request = pendingRequests[0]
    const readyWorker = [...workers].find((worker) => (
      worker.ready && !worker.closed && !worker.retiring && worker.config.key === request.config.key
    ))
    if (request.command === "engine.status" && readyWorker) {
      pendingRequests.shift()
      request.resolve(readyWorker.status)
      continue
    }
    let worker = findIdleWorker(request.config.key)
    if (!worker && workers.size < maxWorkerCount) {
      const initializingWorker = [...workers].some((candidate) => (
        !candidate.ready && !candidate.closed && !candidate.retiring && candidate.config.key === request.config.key
      ))
      if (!readyWorker && initializingWorker) return
      worker = createWorker(request.config, request.startupTimeoutMs)
    }
    if (!worker) {
      const incompatibleWorker = [...workers].find((candidate) => (
        !candidate.activeRequest
        && !candidate.retiring
        && candidate.config.key !== request.config.key
      ))
      if (incompatibleWorker) retireWorker(incompatibleWorker)
      return
    }
    pendingRequests.shift()
    assignRequest(worker, request)
  }
}

function findIdleWorker(configKey) {
  return [...workers].find((worker) => (
    worker.ready
    && !worker.closed
    && !worker.retiring
    && !worker.activeRequest
    && worker.config.key === configKey
  ))
}

function createWorker(config, startupTimeoutMs) {
  const child = spawn(config.command, config.args, {
    cwd: config.cwd,
    env: config.env,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  })
  const worker = {
    activeRequest: null,
    child,
    closed: false,
    config,
    retiring: false,
    ready: false,
    status: null,
    spawned: false,
    startupTimer: null,
    killTimer: null,
    stderr: "",
    stdout: "",
  }
  workers.add(worker)
  worker.startupTimer = setTimeout(() => {
    failActiveRequest(worker, {
      ok: false,
      error: {
        code: "engine_start_timeout",
        message: `RxnCanvas local parser could not finish starting within ${startupTimeoutMs}ms.`,
      },
    })
    retireWorker(worker)
  }, startupTimeoutMs)

  child.once("spawn", () => {
    recordPerformanceEvent("engine-spawned", { workerPid: child.pid })
    worker.spawned = true
    if (worker.retiring) return
    child.stdin.write(`${JSON.stringify({ command: "engine.status" })}\n`)
  })
  child.stdout.on("data", (chunk) => handleWorkerStdout(worker, chunk))
  child.stderr.on("data", (chunk) => {
    worker.stderr = (worker.stderr + chunk.toString("utf8")).slice(-16384)
  })
  child.stdin.on("error", (error) => {
    if (!worker.spawned || !worker.activeRequest) return
    failActiveRequest(worker, {
      ok: false,
      error: { code: "engine_write_failed", message: error.message },
    })
    retireWorker(worker)
  })
  child.on("error", (error) => {
    failActiveRequest(worker, engineUnavailableResponse(error.message))
    retireWorker(worker)
  })
  child.on("close", () => handleWorkerClose(worker))
  return worker
}

function assignRequest(worker, request) {
  worker.activeRequest = request
  if (worker.ready) writeActiveRequest(worker)
}

function writeActiveRequest(worker) {
  const request = worker.activeRequest
  if (!request || !worker.ready || worker.closed || worker.retiring) return
  worker.stderr = ""
  request.timer = setTimeout(() => {
    if (worker.activeRequest !== request) return
    failActiveRequest(worker, {
      ok: false,
      error: {
        code: "engine_timeout",
        message: `RxnCanvas local engine did not respond within ${request.timeoutMs}ms.`,
      },
    })
    retireWorker(worker)
  }, request.timeoutMs)
  worker.child.stdin.write(`${request.payload}\n`, (error) => {
    if (!error || worker.activeRequest !== request) return
    failActiveRequest(worker, {
      ok: false,
      error: { code: "engine_write_failed", message: error.message },
    })
    retireWorker(worker)
  })
}

function handleWorkerStdout(worker, chunk) {
  if (worker.retiring || worker.closed) return
  worker.stdout += chunk.toString("utf8")
  while (true) {
    const newlineIndex = worker.stdout.indexOf("\n")
    if (newlineIndex < 0) return
    const line = worker.stdout.slice(0, newlineIndex).replace(/\r$/, "")
    worker.stdout = worker.stdout.slice(newlineIndex + 1)
    if (!line.trim()) continue
    if (!worker.activeRequest) {
      retireWorker(worker)
      return
    }
    const parsed = parseEngineResponse(line)
    if (!parsed) {
      failActiveRequest(worker, badResponse(worker.stderr))
      retireWorker(worker)
      return
    }
    if (!worker.ready) {
      clearTimeout(worker.startupTimer)
      if (parsed.ok !== true || parsed.data?.status !== "ready") {
        failActiveRequest(worker, parsed.ok === false ? parsed : badResponse(worker.stderr))
        retireWorker(worker)
        return
      }
      worker.ready = true
      recordPerformanceEvent("engine-ready", { workerPid: worker.child.pid })
      worker.status = parsed
      if (worker.activeRequest.command === "engine.status") finishActiveRequest(worker, parsed)
      else writeActiveRequest(worker)
      scheduleDispatch()
    } else {
      finishActiveRequest(worker, parsed)
    }
    if (worker.stdout.split(/\r?\n/).some((extraLine) => extraLine.trim())) {
      retireWorker(worker)
      return
    }
  }
}

function handleWorkerClose(worker) {
  if (worker.closed) return
  worker.closed = true
  clearTimeout(worker.startupTimer)
  clearTimeout(worker.killTimer)
  if (worker.activeRequest) {
    const parsed = worker.ready ? parseEngineResponse(worker.stdout) : null
    finishActiveRequest(worker, parsed || badResponse(worker.stderr))
  }
  workers.delete(worker)
  scheduleDispatch()
}

function finishActiveRequest(worker, response) {
  const request = worker.activeRequest
  if (!request) return
  worker.activeRequest = null
  clearTimeout(request.timer)
  request.resolve(response)
  scheduleDispatch()
}

function failActiveRequest(worker, response) {
  finishActiveRequest(worker, response)
}

function retireWorker(worker) {
  if (worker.retiring || worker.closed) return
  worker.retiring = true
  clearTimeout(worker.startupTimer)
  worker.child.kill()
  worker.killTimer = setTimeout(() => {
    if (!worker.closed) worker.child.kill("SIGKILL")
  }, 1000)
}

function badResponse(stderr) {
  return {
    ok: false,
    error: {
      code: "engine_bad_response",
      message: stderr.trim() || "RxnCanvas local engine returned an unreadable response.",
    },
  }
}

function engineUnavailableResponse(message) {
  return {
    ok: false,
    error: { code: "engine_unavailable", message },
  }
}

function shutdownEngineWorkers() {
  if (shutdownPromise) return shutdownPromise
  const response = engineUnavailableResponse("RxnCanvas local engine is shutting down.")
  for (const request of pendingRequests.splice(0)) request.resolve(response)

  const activeWorkers = [...workers]
  const workerClosures = activeWorkers.map(waitForWorkerClose)
  for (const worker of activeWorkers) {
    failActiveRequest(worker, response)
    retireWorker(worker)
  }
  shutdownPromise = Promise.all(workerClosures).then(() => {
    materializedPackagedEngine = null
    shutdownPromise = null
  })
  return shutdownPromise
}

function waitForWorkerClose(worker) {
  if (worker.closed) return Promise.resolve()
  return new Promise((resolve) => {
    worker.child.once("close", resolve)
  })
}

function parseEngineResponse(output) {
  const line = output.trim().split(/\r?\n/).filter(Boolean).at(-1)
  if (!line) return null
  try {
    return JSON.parse(line)
  } catch {
    return null
  }
}

function resolveEngineCommand() {
  if (process.env.RXNCANVAS_ENGINE_COMMAND) {
    const parts = process.env.RXNCANVAS_ENGINE_COMMAND.split(" ").filter(Boolean)
    return [parts[0], parts.slice(1)]
  }
  if (isPackagedAppRuntime() && process.resourcesPath) {
    const directoryName = process.platform === "darwin" ? "rxncanvas-engine.app" : "rxncanvas-engine"
    return [resolveMaterializedPackagedEngine(path.join(process.resourcesPath, "engine", directoryName)), []]
  }
  const venv = path.join(defaultRepoRoot, "web", ".engine-build", "dev-venv")
  const venvPython = process.platform === "win32" ? path.join(venv, "Scripts", "python.exe") : path.join(venv, "bin", "python")
  const python = process.env.RXNCANVAS_PYTHON
    || (fs.existsSync(venvPython) ? venvPython : process.platform === "win32" ? "python" : "python3")
  return [python, ["-m", "rxncanvas.engine_ipc"]]
}

function isPackagedAppRuntime() {
  return __dirname.split(path.sep).includes("app.asar")
}

function resolveMaterializedPackagedEngine(sourcePath) {
  if (materializedPackagedEngine?.sourcePath === sourcePath && fs.existsSync(materializedPackagedEngine.executablePath)) {
    return materializedPackagedEngine.executablePath
  }
  const cacheDirectory = path.join(require("electron").app.getPath("userData"), "engine-runtimes")
  recordPerformanceEvent("runtime-prepare-start")
  const executablePath = materializeEngineRuntime(sourcePath, cacheDirectory)
  recordPerformanceEvent("runtime-prepared")
  materializedPackagedEngine = { executablePath, sourcePath }
  return executablePath
}

function engineEnvironment(repoRoot) {
  return {
    ...process.env,
    PYTHONPATH: process.env.PYTHONPATH
      ? `${repoRoot}${path.delimiter}${process.env.PYTHONPATH}`
      : repoRoot,
  }
}

module.exports = {
  getEngineStatus,
  runEngineRequest,
  shutdownEngineWorkers,
}
