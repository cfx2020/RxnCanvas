const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawn } = require("node:child_process")
const { createInterface } = require("node:readline")
const { performance } = require("node:perf_hooks")
const { materializeEngineRuntime } = require("../electron/engine-runtime.cjs")

const repoRoot = path.resolve(__dirname, "../..")
const budgets = { freshReadyMs: 5000, warmReadyMs: 2000, firstParseMs: 1000 }

async function measureRuntime(sourceDirectory, cacheDirectory, label) {
  const started = performance.now()
  const executable = materializeEngineRuntime(sourceDirectory, cacheDirectory)
  const preparationMs = performance.now() - started
  const child = spawn(executable, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
  const lines = createInterface({ input: child.stdout })
  let pending = null
  let stderr = ""
  const closed = new Promise((resolve) => child.once("close", resolve))
  child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-16384) })
  const fail = (error) => pending?.reject(error)
  child.on("error", fail)
  child.once("close", (code) => fail(new Error(`Parser exited (${code}): ${stderr}`)))
  lines.on("line", (line) => {
    if (!line.trim() || !pending) return
    try {
      const response = JSON.parse(line)
      if (!response.ok) throw new Error(JSON.stringify(response))
      pending.resolve(response.data)
    } catch (error) {
      pending.reject(error)
    }
  })
  const request = (payload) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Parser timed out: ${stderr}`)), 60000)
    pending = {
      resolve: (data) => { clearTimeout(timer); pending = null; resolve(data) },
      reject: (error) => { clearTimeout(timer); pending = null; reject(error) },
    }
    child.stdin.write(`${JSON.stringify(payload)}\n`)
  })
  try {
    const status = await request({ command: "engine.status" })
    assert.equal(status.status, "ready")
    assert.equal(status.dependencies.cclib.available, true)
    const readyMs = performance.now() - started
    const parses = []
    for (const [name, sourceKind, energy] of [
      ["gaussian-water.log", "Gaussian", -76.431],
      ["orca-water.out", "ORCA", -76.3456789],
    ]) {
      const parseStarted = performance.now()
      const data = await request({
        command: "import.preview",
        files: [{ name, sourcePath: path.join(repoRoot, "tests/fixtures", name) }],
      })
      const parseMs = performance.now() - parseStarted
      const parsed = data.files?.[0]?.parse
      assert.equal(parsed?.parsed, true, JSON.stringify(parsed))
      assert.equal(parsed.parseScope, "full-file")
      assert.equal(parsed.sourceKind, sourceKind)
      assert.equal(parsed.coordinatePreview.atomCount, 3)
      assert.ok(Math.abs(parsed.energyGas - energy) < 1e-6, JSON.stringify(parsed))
      parses.push({ name, parseMs })
    }
    return { label, pid: child.pid, preparationMs, readyMs, parses }
  } finally {
    child.kill()
    await closed
    lines.close()
  }
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log("Measure packaged parser fresh-cache and warm startup, plus first Gaussian/ORCA full-file parsing.\nUsage: node scripts/perf-engine.cjs [engine-directory]")
    return
  }
  const directoryName = process.platform === "darwin" ? "rxncanvas-engine.app" : "rxncanvas-engine"
  const sourceDirectory = path.resolve(process.argv[2] || path.join(__dirname, "../engine", directoryName))
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-perf-engine-"))
  try {
    const cacheDirectory = path.join(temporaryDirectory, "cache")
    const fresh = await measureRuntime(sourceDirectory, cacheDirectory, "fresh-cache")
    const warm = await measureRuntime(sourceDirectory, cacheDirectory, "warm-cache")
    console.log(JSON.stringify({ sourceDirectory, platform: process.platform, budgets, runs: [fresh, warm] }, null, 2))
    assert.ok(fresh.readyMs <= budgets.freshReadyMs, `Fresh ready ${fresh.readyMs.toFixed(0)} ms > ${budgets.freshReadyMs} ms`)
    assert.ok(warm.readyMs <= budgets.warmReadyMs, `Warm ready ${warm.readyMs.toFixed(0)} ms > ${budgets.warmReadyMs} ms`)
    for (const run of [fresh, warm]) {
      for (const parse of run.parses) {
        assert.ok(parse.parseMs <= budgets.firstParseMs, `${run.label} ${parse.name}: ${parse.parseMs.toFixed(0)} ms > ${budgets.firstParseMs} ms`)
      }
    }
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true })
  }
}

if (require.main === module) {
  main().catch((error) => { console.error(error); process.exitCode = 1 })
}
