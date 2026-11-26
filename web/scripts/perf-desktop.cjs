const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { performance } = require("node:perf_hooks")
const { setTimeout: delay } = require("node:timers/promises")
const { parseArgs } = require("node:util")
const { _electron } = require("playwright")
const { graphRows, diffRows } = require("../shared/project-rows.mjs")
const { createProjectDocument, syntheticProjectFixture, syntheticSourcePayload, interactionOptions, measureCanvasInteractions, assertBudgets } = require("./perf-e2e.cjs")
const { traceCategories } = require("./perf-trace.cjs")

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

async function measure(executablePath, profile, projects, label, includeInteractions, options) {
  fs.mkdirSync(profile, { recursive: true })
  fs.writeFileSync(path.join(profile, "recent-projects.json"), JSON.stringify({
    version: 1,
    activeProjectPath: projects[0],
    projectPaths: projects,
  }))
  const errors = []
  const eventFile = path.join(profile, `${label}-startup.jsonl`)
  const launchEpochMs = performance.timeOrigin + performance.now()
  const started = performance.now()
  let application
  let pid
  try {
    application = await _electron.launch({
      executablePath,
      args: [
        `--user-data-dir=${profile}`,
        ...(options.disableFeatures ? [`--disable-features=${options.disableFeatures}`] : []),
      ],
      env: {
        ...process.env,
        RXNCANVAS_DESKTOP_USER_DATA_DIR: profile,
        RXNCANVAS_DESKTOP_DEV_SERVER: "",
        RXNCANVAS_ENGINE_COMMAND: "",
        RXNCANVAS_PERF_STARTUP_FILE: eventFile,
      },
      timeout: 60_000,
    })
    pid = application.process().pid
    const runtime = await application.evaluate(({ app }) => ({
      userData: app.getPath("userData"), packaged: app.isPackaged, versions: process.versions,
    }))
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
    const startupEvents = fs.existsSync(eventFile)
      ? fs.readFileSync(eventFile, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line))
      : []
    assert.ok(startupEvents.some((event) => event.event === "engine-ready"),
      "Rebuild the packaged app to record engine readiness during startup.")
    const timeline = startupEvents.map(({ event, atEpochMs, ...details }) => ({ event, sinceLaunchMs: atEpochMs - launchEpochMs, ...details }))
    timeline.push({ event: "workspace-ready", sinceLaunchMs: launchToReadyMs })
    const status = await page.evaluate(() => window.rxncanvasDesktop.getEngineStatus())
    assert.equal(status.ok, true, JSON.stringify(status))
    assert.equal(status.data.runtime, "bundled-python")
    assert.equal(status.data.dependencies.cclib.available, true)
    const gpuFeatures = await application.evaluate(({ app }) => app.getGPUFeatureStatus())
    let firstParse
    if (options.parseSource) {
      const parseStarted = performance.now()
      timeline.push({ event: "first-log-parse-start", sinceLaunchMs: parseStarted - started })
      const parseProjectId = "perf-source-import"
      const rows = graphRows({ project: { id: parseProjectId, label: "Parse measurement" }, activeCanvasId: "c", canvases: [{ id: "c", label: "Canvas", nodes: [], edges: [], barriers: [], viewport: { x: 0, y: 0, zoom: 1 } }] })
      firstParse = await page.evaluate(async ({ source, project }) => {
        await window.rxncanvasDesktop.createProject(project)
        try {
          const response = await window.rxncanvasDesktop.importSourceFiles({ projectId: project.projectId, files: [source] })
          const file = response.data?.files?.[0]
          return {
            ok: response.ok, error: response.error ?? file?.error, parsed: file?.parse?.parsed,
            scope: file?.parse?.parseScope, kind: file?.parse?.sourceKind,
            atomCount: file?.parse?.coordinatePreview?.atomCount, bytes: file?.size,
          }
        } finally { await window.rxncanvasDesktop.forgetProject({ projectId: project.projectId }) }
      }, { source: { id: "perf-source", name: path.basename(options.parseSource), sourcePath: options.parseSource }, project: { projectId: parseProjectId, changes: { tables: diffRows(undefined, rows), sources: [], images: [] } } })
      timeline.push({ event: "first-log-parse-complete", sinceLaunchMs: performance.now() - started })
      assert.equal(firstParse.ok, true, JSON.stringify(firstParse))
      assert.equal(firstParse.parsed, true, JSON.stringify(firstParse))
      assert.equal(firstParse.scope, "full-file")
      firstParse.durationMs = performance.now() - parseStarted
    }
    if (includeInteractions || options.manualMs) await page.setViewportSize({ width: 1440, height: 900 })
    const traceDirectory = includeInteractions || options.manualMs ? process.env.RXNCANVAS_PERF_TRACE_DIR : null
    if (traceDirectory) {
      fs.mkdirSync(traceDirectory, { recursive: true })
      await application.evaluate(({ contentTracing }, categories) => contentTracing.startRecording({
        included_categories: categories,
        trace_buffer_size_in_kb: 100_000,
      }), traceCategories)
    }
    let interactions
    let manualCapture
    let tracePath
    try {
      if (options.manualMs) {
        const start = await page.evaluate(() => {
          performance.mark("rxncanvas:manual:start")
          return performance.now()
        })
        console.error(`Manual capture ready for ${options.manualMs / 1000} s. Keep this test window in front; use the real trackpad to pan and zoom. No automated input is sent.`)
        await delay(options.manualMs)
        manualCapture = await page.evaluate((startTime) => {
          performance.measure("rxncanvas:manual", { start: startTime, end: performance.now() })
          return { durationMs: performance.now() - startTime, visibility: document.visibilityState, focused: document.hasFocus() }
        }, start)
      } else {
        interactions = includeInteractions ? await measureCanvasInteractions(page, options) : undefined
      }
    } finally {
      if (traceDirectory) {
        tracePath = await application.evaluate(({ contentTracing }, destination) => contentTracing.stopRecording(destination),
          path.resolve(traceDirectory, `${label}.json`))
      }
    }
    assert.deepEqual(errors, [])
    return { label, launchToReadyMs, timeline, firstParse, versions: runtime.versions, gpuFeatures, ...workspace, interactions, manualCapture, tracePath, errors }
  } finally {
    if (application) {
      try {
        // Discard benchmark edits without a close/save dialog.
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
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    help: { type: "boolean" },
    interactions: { type: "boolean" },
    "idle-ms": { type: "string" },
    "drag-repeats": { type: "string" },
    "parse-source": { type: "string" },
    executable: { type: "string" },
    samples: { type: "string" },
    "disable-features": { type: "string" },
    "fresh-only": { type: "boolean" },
    "select-before-idle": { type: "boolean" },
    "manual-ms": { type: "string" },
  } })
  if (values.help) {
    console.log([
      "Measure packaged workspace startup with a fresh profile/cache and a reused cache.",
      "Usage: node scripts/perf-desktop.cjs [--interactions] [project.rxncanvas ...]",
      "Build the app first. The first project is active; every supplied document is restored.",
      "Without arguments, use the dense synthetic workspace and enforce 5 s fresh / 3 s reused budgets.",
      "Custom documents include complete SQLite copy and overview I/O; their timings are reported without a size-independent budget.",
      "--interactions also measures drag, continuous/sparse wheel pan and Ctrl+wheel zoom using the browser frame budgets.",
      "Use --idle-ms <milliseconds> and --drag-repeats <count> with --interactions for idle and repeated-drag measurements.",
      "Use --parse-source <real.log> to time the first full-file import, including original-byte staging, after workspace readiness.",
      "Use --samples <1..20> for independent fresh/reused profile pairs, or --executable <path> to select a specific packaged build.",
      "--disable-features <Chromium-feature> is a diagnostic launch experiment; the result records actual GPU feature status.",
      "--fresh-only omits the reused launch when a single fresh-profile diagnostic run is needed.",
      "--select-before-idle selects the drag target first to distinguish selection setup from idle recovery.",
      "--manual-ms <1000..3600000> records one fresh-profile session of real input instead of automated interactions; requires RXNCANVAS_PERF_TRACE_DIR.",
      "Manual capture opens disposable document copies; normal Save writes only to those copies.",
      "Set RXNCANVAS_PERF_TRACE_DIR with --interactions to retain local Chromium traces; tracing can affect timings.",
      "Profiles and extracted workspaces are isolated and removed. Original documents are never saved.",
      "Fresh cache does not simulate an OS reboot, first download, or a new machine's security assessment.",
    ].join("\n"))
    return
  }
  const executablePath = values.executable ? path.resolve(values.executable) : packagedExecutable()
  const samples = Number(values.samples ?? 1)
  assert.ok(Number.isSafeInteger(samples) && samples >= 1 && samples <= 20, "--samples must be from 1 to 20.")
  const manualMs = values["manual-ms"] === undefined ? 0 : Number(values["manual-ms"])
  if (values["manual-ms"] !== undefined) {
    assert.ok(Number.isSafeInteger(manualMs) && manualMs >= 1000 && manualMs <= 3_600_000, "--manual-ms must be from 1000 to 3600000.")
    assert.ok(process.env.RXNCANVAS_PERF_TRACE_DIR, "--manual-ms requires RXNCANVAS_PERF_TRACE_DIR.")
    assert.ok(!values.interactions && samples === 1 && !values["parse-source"],
      "--manual-ms cannot be combined with --interactions, --samples > 1, or --parse-source.")
  }
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-perf-desktop-"))
  try {
    const includeInteractions = values.interactions
    const options = {
      ...interactionOptions(values),
      parseSource: values["parse-source"] ? path.resolve(values["parse-source"]) : null,
      disableFeatures: values["disable-features"],
      manualMs,
    }
    if (options.parseSource) assert.ok(fs.statSync(options.parseSource).isFile(), "Parse source must be a file.")
    assert.ok(includeInteractions || (!values["idle-ms"] && !values["drag-repeats"] && !values["select-before-idle"]),
      "Idle and drag options require --interactions.")
    const customProjects = positionals.map((file) => path.resolve(file))
    for (const project of customProjects) {
      assert.ok(project.toLowerCase().endsWith(".rxncanvas") && fs.statSync(project).isFile(), `Not a project document: ${project}`)
    }
    assert.equal(new Set(customProjects).size, customProjects.length, "Supply each project only once.")
    let projects = customProjects
    if (projects.length === 0) {
      const fixture = syntheticProjectFixture()
      const archive = await createProjectDocument(JSON.stringify(fixture), Buffer.from(syntheticSourcePayload()))
      const project = path.join(temporary, "Performance test.rxncanvas")
      fs.writeFileSync(project, archive.bytes)
      projects = [project]
    } else if (manualMs) {
      projects = customProjects.map((original, index) => {
        const directory = path.join(temporary, `input-${index + 1}`)
        fs.mkdirSync(directory)
        const copy = path.join(directory, path.basename(original))
        fs.copyFileSync(original, copy)
        return copy
      })
    }
    const runs = []
    for (let sample = 0; sample < samples; sample++) {
      const profile = path.join(temporary, `profile-${sample + 1}`)
      for (const mode of values["fresh-only"] || manualMs ? ["fresh-cache"] : ["fresh-cache", "reused-cache"]) {
        const label = samples === 1 ? mode : `${mode}-${sample + 1}`
        console.error(`Measuring ${label}.`)
        runs.push(await measure(executablePath, profile, projects, label, includeInteractions, options))
      }
    }
    if (customProjects.length === 0) {
      for (const run of runs) assert.equal(run.nodes, 56, "The dense workspace must restore all nodes.")
    }
    const budgets = customProjects.length === 0 && !manualMs ? { freshReadyMs: 5000, reusedReadyMs: 3000 } : null
    console.log(JSON.stringify({
      executablePath, platform: process.platform,
      inputs: projects.map((file) => ({ name: path.basename(file), archiveBytes: fs.statSync(file).size })),
      sourceMode: customProjects.length ? "supplied documents" : "synthetic full sources",
      budgets, disabledFeatures: options.disableFeatures ?? null, runs,
    }, null, 2))
    if (includeInteractions) {
      for (const run of runs) assert.deepEqual(run.interactions.canvasSize, runs[0].interactions.canvasSize, "All runs must measure the same canvas geometry.")
    }
    for (const run of runs) {
      if (run.interactions) assertBudgets({ ...run.interactions, consoleErrors: run.errors })
      if (budgets) {
        const budget = run.label.startsWith("fresh-cache") ? budgets.freshReadyMs : budgets.reusedReadyMs
        assert.ok(run.launchToReadyMs <= budget, `${run.label} workspace ready ${run.launchToReadyMs.toFixed(0)} ms > ${budget} ms`)
      }
    }
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true })
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1 })
