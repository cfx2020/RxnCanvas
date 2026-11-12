const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { performance } = require("node:perf_hooks")
const { _electron } = require("playwright")
const { strToU8 } = require("fflate")
const { createProjectArchive, syntheticProjectFixture, syntheticSourcePayload, measureCanvasInteractions, assertBudgets } = require("./perf-e2e.cjs")

const webRoot = path.resolve(__dirname, "..")

function packagedExecutable() {
  const release = path.join(webRoot, "release")
  const candidates = process.platform === "darwin"
    ? fs.readdirSync(release).map((name) => path.join(release, name, "RxnCanvas.app", "Contents", "MacOS", "RxnCanvas"))
    : [path.join(release, process.platform === "win32" ? "win-unpacked/RxnCanvas.exe" : "linux-unpacked/rxncanvas")]
  const executable = candidates.find((candidate) => fs.existsSync(candidate))
  if (!executable) throw new Error("Build the packaged app with desktop:pack or desktop:pack:win first.")
  return executable
}

async function measure(executablePath, profile, projects, label, includeInteractions) {
  fs.mkdirSync(profile, { recursive: true })
  fs.writeFileSync(path.join(profile, "recent-projects.json"), JSON.stringify({
    version: 1,
    activeProjectPath: projects[0],
    projectPaths: projects,
  }))
  const errors = []
  const started = performance.now()
  let application
  let pid
  try {
    application = await _electron.launch({
      executablePath,
      args: [`--user-data-dir=${profile}`],
      env: {
        ...process.env,
        RXNCANVAS_DESKTOP_USER_DATA_DIR: profile,
        RXNCANVAS_DESKTOP_DEV_SERVER: "",
        RXNCANVAS_ENGINE_COMMAND: "",
      },
      timeout: 60_000,
    })
    pid = application.process().pid
    const runtime = await application.evaluate(({ app }) => ({ userData: app.getPath("userData"), packaged: app.isPackaged }))
    assert.equal(fs.realpathSync(runtime.userData), fs.realpathSync(profile), "Packaged benchmark must use its isolated profile.")
    assert.equal(runtime.packaged, true)
    const page = await application.firstWindow()
    page.on("pageerror", (error) => errors.push(error.message))
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text())
    })
    await page.waitForFunction((expected) => (
      document.querySelector(".project-rail")
      && !document.querySelector(".startup-restore-view")
      && document.querySelectorAll(".project-rail-item").length === expected
    ), projects.length, { timeout: 60_000 })
    const workspace = await page.evaluate(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return {
        nodes: document.querySelectorAll(".reaction-node").length,
        sourceCards: document.querySelectorAll(".project-file-card").length,
        projects: Array.from(document.querySelectorAll(".project-rail-item")).map((item) => item.textContent?.trim()),
        navigationToReadyMs: performance.now(),
      }
    })
    const launchToReadyMs = performance.now() - started
    const status = await page.evaluate(() => window.rxncanvasDesktop.getEngineStatus())
    assert.equal(status.ok, true, JSON.stringify(status))
    assert.equal(status.data.runtime, "bundled-python")
    assert.equal(status.data.dependencies.cclib.available, true)
    if (includeInteractions) await page.setViewportSize({ width: 1440, height: 900 })
    const traceDirectory = includeInteractions ? process.env.RXNCANVAS_PERF_TRACE_DIR : null
    if (traceDirectory) {
      fs.mkdirSync(traceDirectory, { recursive: true })
      await application.evaluate(({ contentTracing }) => contentTracing.startRecording({
        included_categories: ["toplevel", "devtools.timeline", "v8", "blink.user_timing", "disabled-by-default-devtools.timeline"],
        trace_buffer_size_in_kb: 100_000,
      }))
    }
    let interactions
    let tracePath
    try {
      interactions = includeInteractions ? await measureCanvasInteractions(page) : undefined
    } finally {
      if (traceDirectory) {
        tracePath = await application.evaluate(({ contentTracing }, destination) => contentTracing.stopRecording(destination),
          path.resolve(traceDirectory, `${label}.json`))
      }
    }
    assert.deepEqual(errors, [])
    return { label, launchToReadyMs, ...workspace, interactions, tracePath, errors }
  } finally {
    if (application) {
      try {
        // Only the isolated benchmark window is discarded; input documents are never saved.
        await application.evaluate(({ BrowserWindow }) => {
          for (const window of BrowserWindow.getAllWindows()) window.destroy()
        })
      } finally {
        await application.close()
      }
    }
    if (pid) {
      for (const name of fs.readdirSync(os.tmpdir())) {
        if (name.startsWith(`rxncanvas-documents-${pid}-`)) {
          fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true })
        }
      }
    }
  }
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log([
      "Measure packaged workspace startup with a fresh profile/cache and a reused cache.",
      "Usage: node scripts/perf-desktop.cjs [--interactions] [project.rxncanvas ...]",
      "Build the app first. The first project is active; every supplied document is restored.",
      "Without arguments, use the dense synthetic workspace and enforce 5 s fresh / 3 s reused budgets.",
      "Custom documents include real source extraction and validation I/O; their timings are reported without a size-independent budget.",
      "--interactions also measures drag, continuous/sparse wheel pan and Ctrl+wheel zoom using the browser frame budgets.",
      "Set RXNCANVAS_PERF_TRACE_DIR with --interactions to retain local Chromium traces; tracing can affect timings.",
      "Profiles and extracted workspaces are isolated and removed. Original documents are never saved.",
      "Fresh cache does not simulate an OS reboot, first download, or a new machine's security assessment.",
    ].join("\n"))
    return
  }
  const executablePath = packagedExecutable()
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-perf-desktop-"))
  try {
    const includeInteractions = process.argv.includes("--interactions")
    const customProjects = process.argv.slice(2).filter((arg) => arg !== "--interactions").map((file) => path.resolve(file))
    for (const project of customProjects) {
      assert.ok(project.toLowerCase().endsWith(".rxncanvas") && fs.statSync(project).isFile(), `Not a project document: ${project}`)
    }
    assert.equal(new Set(customProjects).size, customProjects.length, "Supply each project only once.")
    let projects = customProjects
    if (projects.length === 0) {
      const fixture = syntheticProjectFixture()
      const archive = createProjectArchive(JSON.stringify(fixture), strToU8(syntheticSourcePayload()))
      const project = path.join(temporary, "Performance test.rxncanvas")
      fs.writeFileSync(project, archive.bytes)
      projects = [project]
    }
    const profile = path.join(temporary, "profile")
    const fresh = await measure(executablePath, profile, projects, "fresh-cache", includeInteractions)
    const reused = await measure(executablePath, profile, projects, "reused-cache", includeInteractions)
    if (customProjects.length === 0) {
      for (const run of [fresh, reused]) assert.equal(run.nodes, 56, "The dense workspace must restore all nodes.")
    }
    const budgets = customProjects.length === 0 ? { freshReadyMs: 5000, reusedReadyMs: 3000 } : null
    console.log(JSON.stringify({
      executablePath, platform: process.platform,
      inputs: projects.map((file) => ({ name: path.basename(file), archiveBytes: fs.statSync(file).size })),
      sourceMode: customProjects.length ? "supplied documents" : "synthetic full sources",
      budgets, runs: [fresh, reused],
    }, null, 2))
    if (includeInteractions) {
      assert.deepEqual(fresh.interactions.canvasSize, reused.interactions.canvasSize, "Both runs must measure the same canvas geometry.")
    }
    for (const run of [fresh, reused]) {
      if (run.interactions) assertBudgets({ ...run.interactions, consoleErrors: run.errors })
    }
    if (budgets) {
      assert.ok(fresh.launchToReadyMs <= budgets.freshReadyMs, `Fresh workspace ready ${fresh.launchToReadyMs.toFixed(0)} ms > ${budgets.freshReadyMs} ms`)
      assert.ok(reused.launchToReadyMs <= budgets.reusedReadyMs, `Reused workspace ready ${reused.launchToReadyMs.toFixed(0)} ms > ${budgets.reusedReadyMs} ms`)
    }
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true })
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1 })
