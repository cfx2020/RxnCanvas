const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const test = require("node:test")
const { execFile } = require("node:child_process")
const { promisify } = require("node:util")

const { materializeEngineRuntime } = require("./engine-runtime.cjs")
const { runEngineRequest, shutdownEngineWorkers } = require("./engine-bridge.cjs")
const executableRelativePath = process.platform === "darwin"
  ? path.join("Contents", "MacOS", "rxncanvas-engine")
  : process.platform === "win32" ? "rxncanvas-engine.exe" : "rxncanvas-engine"

test("materialized packaged engine remains stable when its source is replaced", (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-engine-materialized-"))
  const sourceDirectory = path.join(tempDir, "source")
  const sourcePath = path.join(sourceDirectory, executableRelativePath)
  const executableDirectory = path.dirname(sourcePath)
  const runtimeDirectory = path.join(tempDir, "runtime")
  fs.mkdirSync(path.join(executableDirectory, "_internal"), { recursive: true })
  fs.writeFileSync(sourcePath, "engine-before-rebuild", "utf8")
  fs.writeFileSync(path.join(executableDirectory, "_internal", "dependency"), "dependency-before-rebuild")
  if (process.platform !== "win32") fs.symlinkSync("dependency", path.join(executableDirectory, "_internal", "library"))
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }))

  const executablePath = materializeEngineRuntime(sourceDirectory, runtimeDirectory)
  if (process.platform === "darwin") assert.match(executablePath, /\.app\/Contents\/MacOS\/rxncanvas-engine$/)
  const originalInode = fs.statSync(executablePath).ino
  const originalDependencyInode = fs.statSync(path.join(path.dirname(executablePath), "_internal", "dependency")).ino
  assert.equal(materializeEngineRuntime(sourceDirectory, runtimeDirectory), executablePath)
  assert.equal(fs.statSync(executablePath).ino, originalInode)
  // A previously published runtime can seed reuse before an object store exists.
  fs.rmSync(path.join(runtimeDirectory, "objects"), { recursive: true })
  fs.writeFileSync(sourcePath, "engine-after-rebuild", "utf8")
  const updatedExecutablePath = materializeEngineRuntime(sourceDirectory, runtimeDirectory)
  assert.notEqual(updatedExecutablePath, executablePath)
  assert.equal(fs.readFileSync(updatedExecutablePath, "utf8"), "engine-after-rebuild")
  assert.equal(
    fs.statSync(path.join(path.dirname(updatedExecutablePath), "_internal", "dependency")).ino,
    originalDependencyInode,
    "unchanged dependencies should retain their assessed file identity across engine updates",
  )
  fs.writeFileSync(path.join(executableDirectory, "_internal", "dependency"), "updated-dependency")
  const newDependencyExecutablePath = materializeEngineRuntime(sourceDirectory, runtimeDirectory)
  assert.notEqual(newDependencyExecutablePath, updatedExecutablePath)
  fs.unlinkSync(path.join(path.dirname(newDependencyExecutablePath), "_internal", "dependency"))
  const repairedExecutablePath = materializeEngineRuntime(sourceDirectory, runtimeDirectory)
  assert.notEqual(repairedExecutablePath, newDependencyExecutablePath)
  assert.equal(fs.readFileSync(path.join(path.dirname(repairedExecutablePath), "_internal", "dependency"), "utf8"), "updated-dependency")
  fs.rmSync(sourceDirectory, { recursive: true })

  assert.equal(fs.readFileSync(executablePath, "utf8"), "engine-before-rebuild")
  assert.equal(fs.readFileSync(path.join(path.dirname(executablePath), "_internal", "dependency"), "utf8"), "dependency-before-rebuild")
  if (process.platform !== "win32") {
    assert.notEqual(fs.statSync(executablePath).mode & 0o111, 0)
    assert.equal(fs.readFileSync(path.join(path.dirname(executablePath), "_internal", "library"), "utf8"), "dependency-before-rebuild")
  }
})

test("runtime cache replaces corrupt shared files without writing through published links", (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-runtime-repair-"))
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }))
  const source = path.join(tempDir, "source")
  const cache = path.join(tempDir, "cache")
  const sourcePath = path.join(source, executableRelativePath)
  fs.mkdirSync(path.dirname(sourcePath), { recursive: true })
  fs.writeFileSync(sourcePath, "engine")
  fs.writeFileSync(path.join(path.dirname(sourcePath), "dependency"), "valid")
  const published = path.dirname(materializeEngineRuntime(source, cache))
  const previousDependency = path.join(published, "dependency")
  fs.writeFileSync(previousDependency, "corrupt")
  const repaired = path.dirname(materializeEngineRuntime(source, cache))
  assert.notEqual(repaired, published)
  assert.equal(fs.readFileSync(path.join(repaired, "dependency"), "utf8"), "valid")
  assert.equal(fs.readFileSync(previousDependency, "utf8"), "corrupt")
  assert.notEqual(fs.statSync(path.join(repaired, "dependency")).ino, fs.statSync(previousDependency).ino)
  assert.equal(path.dirname(materializeEngineRuntime(source, cache)), repaired)
})

test("concurrent apps publish complete runtime copies and ignore interrupted preparation", async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-runtime-publish-"))
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }))
  const sourceDirectory = path.join(tempDir, "source")
  const cacheDirectory = path.join(tempDir, "cache")
  const sourcePath = path.join(sourceDirectory, executableRelativePath)
  fs.mkdirSync(path.join(path.dirname(sourcePath), "_internal"), { recursive: true })
  fs.writeFileSync(sourcePath, "complete-executable")
  fs.writeFileSync(path.join(path.dirname(sourcePath), "_internal", "dependency"), Buffer.alloc(1024 * 1024, 7))
  fs.mkdirSync(path.join(cacheDirectory, ".preparing-interrupted"), { recursive: true })
  fs.writeFileSync(path.join(cacheDirectory, ".preparing-interrupted", "incomplete"), "incomplete")
  const script = `const { materializeEngineRuntime } = require(process.argv[1]); console.log(materializeEngineRuntime(process.argv[2], process.argv[3]))`
  const published = await Promise.all(Array.from({ length: 3 }, () => promisify(execFile)(
    process.execPath, ["-e", script, require.resolve("./engine-runtime.cjs"), sourceDirectory, cacheDirectory],
  )))
  for (const result of published) {
    const executablePath = result.stdout.trim()
    assert.equal(fs.readFileSync(executablePath, "utf8"), "complete-executable")
    assert.equal(fs.statSync(path.join(path.dirname(executablePath), "_internal", "dependency")).size, 1024 * 1024)
  }
  const reused = materializeEngineRuntime(sourceDirectory, cacheDirectory)
  assert.ok(published.some((result) => result.stdout.trim() === reused))
})

test("engine worker pool reuses processes, recovers, and shuts down", async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-engine-pool-"))
  const fakeEnginePath = path.join(tempDir, "fake-engine.cjs")
  const previousCommand = process.env.RXNCANVAS_ENGINE_COMMAND
  fs.writeFileSync(fakeEnginePath, `
const fs = require("node:fs")
const readline = require("node:readline")
const input = readline.createInterface({ input: process.stdin })

input.on("line", (line) => {
  const request = JSON.parse(line)
  if (request.logPath) fs.appendFileSync(request.logPath, request.requestId + "\\n")
  if (request.command === "test.crash") process.exit(17)
  if (request.command === "test.hang") return
  const respond = () => process.stdout.write(JSON.stringify({
    ok: true,
    data: { status: "ready", pid: process.pid, requestId: request.requestId || null },
  }) + "\\n")
  setTimeout(respond, request.delayMs || 0)
})
`, "utf8")
  process.env.RXNCANVAS_ENGINE_COMMAND = `${process.execPath} ${fakeEnginePath}`

  t.after(async () => {
    await shutdownEngineWorkers()
    if (previousCommand === undefined) {
      delete process.env.RXNCANVAS_ENGINE_COMMAND
    } else {
      process.env.RXNCANVAS_ENGINE_COMMAND = previousCommand
    }
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  const first = await runEngineRequest({ command: "engine.status" })
  const second = await runEngineRequest({ command: "engine.status" })
  assert.equal(first.ok, true)
  assert.equal(second.data.pid, first.data.pid)

  const concurrent = await Promise.all(Array.from({ length: 9 }, (_, index) => (
    runEngineRequest({ command: "test.delay", delayMs: 30, requestId: index })
  )))
  const concurrentPids = new Set(concurrent.map((response) => response.data.pid))
  assert.equal(concurrent.every((response) => response.ok), true)
  assert.equal(concurrentPids.size, 3)

  const fifoLogPath = path.join(tempDir, "fifo.log")
  await Promise.all([
    runEngineRequest({ command: "test.delay", delayMs: 250, requestId: "block-a", logPath: fifoLogPath }),
    runEngineRequest({ command: "test.delay", delayMs: 250, requestId: "block-b", logPath: fifoLogPath }),
    runEngineRequest({ command: "test.delay", delayMs: 20, requestId: "fifo-1", logPath: fifoLogPath }),
    runEngineRequest({ command: "test.delay", requestId: "fifo-2", logPath: fifoLogPath }),
    runEngineRequest({ command: "test.delay", requestId: "fifo-3", logPath: fifoLogPath }),
  ])
  const fifoStarts = fs.readFileSync(fifoLogPath, "utf8").trim().split(/\r?\n/)
  assert.ok(fifoStarts.indexOf("fifo-1") < fifoStarts.indexOf("fifo-2"))
  assert.ok(fifoStarts.indexOf("fifo-2") < fifoStarts.indexOf("fifo-3"))

  const crashPid = (await runEngineRequest({ command: "engine.status" })).data.pid
  const crashed = await runEngineRequest({ command: "test.crash" })
  assert.equal(crashed.error.code, "engine_bad_response")
  const recoveredAfterCrash = await runEngineRequest({ command: "engine.status" })
  assert.equal(recoveredAfterCrash.ok, true)
  assert.notEqual(recoveredAfterCrash.data.pid, crashPid)

  const timeoutPid = recoveredAfterCrash.data.pid
  const timedOut = await runEngineRequest({ command: "test.hang" }, { timeoutMs: 50 })
  assert.equal(timedOut.error.code, "engine_timeout")
  const recoveredAfterTimeout = await runEngineRequest({ command: "engine.status" })
  assert.equal(recoveredAfterTimeout.ok, true)
  assert.notEqual(recoveredAfterTimeout.data.pid, timeoutPid)

  const livePids = new Set(concurrentPids)
  for (let index = 0; index < 3; index += 1) {
    livePids.add((await runEngineRequest({ command: "engine.status" })).data.pid)
  }
  livePids.add(recoveredAfterTimeout.data.pid)
  const interruptedRequests = Array.from({ length: 5 }, (_, index) => (
    runEngineRequest({ command: "test.delay", delayMs: 500, requestId: `shutdown-${index}` })
  ))
  await new Promise((resolve) => setTimeout(resolve, 20))
  await shutdownEngineWorkers()
  const interruptedResponses = await Promise.all(interruptedRequests)
  assert.equal(interruptedResponses.every((response) => response.error?.code === "engine_unavailable"), true)
  for (const pid of livePids) await assertProcessExited(pid)

  const restarted = await runEngineRequest({ command: "engine.status" })
  assert.equal(restarted.ok, true)
})

test("engine worker pool preserves engine_unavailable", async (t) => {
  const previousCommand = process.env.RXNCANVAS_ENGINE_COMMAND
  process.env.RXNCANVAS_ENGINE_COMMAND = path.join(os.tmpdir(), `rxncanvas-missing-engine-${process.pid}`)
  t.after(async () => {
    await shutdownEngineWorkers()
    if (previousCommand === undefined) {
      delete process.env.RXNCANVAS_ENGINE_COMMAND
    } else {
      process.env.RXNCANVAS_ENGINE_COMMAND = previousCommand
    }
  })

  const response = await runEngineRequest({ command: "engine.status" }, { timeoutMs: 1000 })
  assert.equal(response.error.code, "engine_unavailable")
})

test("cold initialization does not consume the parsing deadline", { timeout: 10000 }, async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-engine-cold-"))
  const fakeEnginePath = path.join(tempDir, "fake-engine.cjs")
  const previousCommand = process.env.RXNCANVAS_ENGINE_COMMAND
  fs.writeFileSync(fakeEnginePath, `
const fs = require("node:fs")
const readline = require("node:readline")
setTimeout(() => {
  readline.createInterface({ input: process.stdin }).on("line", (line) => {
    const request = JSON.parse(line)
    const respond = () => process.stdout.write(JSON.stringify({
      ok: true, data: { status: "ready", requestId: request.requestId, pid: process.pid },
    }) + "\\n")
    if (request.waitPath) {
      const interval = setInterval(() => {
        if (!fs.existsSync(request.waitPath)) return
        clearInterval(interval)
        respond()
      }, 10)
    } else setTimeout(respond, request.delayMs || 0)
  })
}, 300)
`)
  process.env.RXNCANVAS_ENGINE_COMMAND = `${process.execPath} ${fakeEnginePath}`
  t.after(async () => {
    await shutdownEngineWorkers()
    if (previousCommand === undefined) delete process.env.RXNCANVAS_ENGINE_COMMAND
    else process.env.RXNCANVAS_ENGINE_COMMAND = previousCommand
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  const startupRequests = await Promise.all([
    runEngineRequest({ command: "engine.status" }),
    runEngineRequest({ command: "project.validate" }),
    runEngineRequest({ command: "engine.status" }),
  ])
  assert.ok(startupRequests.every((response) => response.ok))
  assert.equal(new Set(startupRequests.map((response) => response.data.pid)).size, 1)
  await shutdownEngineWorkers()

  const releasePath = path.join(tempDir, "release-first-parse")
  let firstParseFinished = false
  const firstParse = runEngineRequest(
    { command: "import.preview", waitPath: releasePath },
    { timeoutMs: 2000, startupTimeoutMs: 2000 },
  ).then((response) => {
    firstParseFinished = true
    return response
  })
  const [statusDuringParse, parallelParse] = await Promise.all([
    runEngineRequest({ command: "engine.status" }),
    runEngineRequest({ command: "import.preview" }),
  ])
  assert.equal(statusDuringParse.ok, true)
  assert.equal(parallelParse.ok, true)
  assert.equal(firstParseFinished, false, "ready handshake must release pending work before the first parse finishes")
  fs.writeFileSync(releasePath, "ready")
  assert.equal((await firstParse).ok, true)
  await shutdownEngineWorkers()

  const results = await Promise.all(Array.from({ length: 9 }, (_, requestId) => (
    runEngineRequest({ command: "import.preview", requestId }, { timeoutMs: 100, startupTimeoutMs: 2000 })
  )))
  assert.ok(results.every((response) => response.ok), JSON.stringify(results))
  assert.deepEqual(results.map((response) => response.data.requestId), [0, 1, 2, 3, 4, 5, 6, 7, 8])
  assert.equal(new Set(results.map((response) => response.data.pid)).size, 3)

  const slowParse = await runEngineRequest({ command: "import.preview", delayMs: 500 }, { timeoutMs: 100 })
  assert.equal(slowParse.error.code, "engine_timeout")
  assert.equal((await runEngineRequest({ command: "engine.status" })).ok, true)
})

test("failed initialization and unresponsive workers release the pool", { timeout: 10000 }, async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-engine-recovery-"))
  const fakeEnginePath = path.join(tempDir, "fake-engine.cjs")
  const modePath = path.join(tempDir, "mode")
  const previousCommand = process.env.RXNCANVAS_ENGINE_COMMAND
  fs.writeFileSync(modePath, "unavailable")
  fs.writeFileSync(fakeEnginePath, `
const fs = require("node:fs")
const readline = require("node:readline")
process.on("SIGTERM", () => {})
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const mode = fs.readFileSync(${JSON.stringify(modePath)}, "utf8")
  const request = JSON.parse(line)
  if (mode === "hang" || request.command === "test.hang") return
  const response = mode === "unavailable"
    ? { ok: false, error: { code: "engine_dependency_unavailable", message: "Missing test dependency" } }
    : { ok: true, data: { status: "ready" } }
  process.stdout.write(JSON.stringify(response) + "\\n")
})
`)
  process.env.RXNCANVAS_ENGINE_COMMAND = `${process.execPath} ${fakeEnginePath}`
  t.after(async () => {
    await shutdownEngineWorkers()
    if (previousCommand === undefined) delete process.env.RXNCANVAS_ENGINE_COMMAND
    else process.env.RXNCANVAS_ENGINE_COMMAND = previousCommand
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  const unavailable = await runEngineRequest({ command: "import.preview" })
  assert.equal(unavailable.error.code, "engine_dependency_unavailable")
  fs.writeFileSync(modePath, "hang")
  const startupTimeout = await runEngineRequest({ command: "import.preview" }, { startupTimeoutMs: 100 })
  assert.equal(startupTimeout.error.code, "engine_start_timeout")
  fs.writeFileSync(modePath, "ready")
  assert.equal((await runEngineRequest({ command: "engine.status" })).ok, true)

  const stuck = await Promise.all(Array.from({ length: 3 }, () => (
    runEngineRequest({ command: "test.hang" }, { timeoutMs: 100 })
  )))
  assert.ok(stuck.every((response) => response.error.code === "engine_timeout"))
  assert.equal((await runEngineRequest({ command: "engine.status" })).ok, true)
})

async function assertProcessExited(pid) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      process.kill(pid, 0)
    } catch (error) {
      if (error.code === "ESRCH") return
      throw error
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.fail(`engine worker ${pid} was still running after shutdown`)
}
