const fs = require("node:fs")
const path = require("node:path")
const { spawn } = require("node:child_process")
const { setTimeout: delay } = require("node:timers/promises")
const { parseArgs, stripVTControlCharacters } = require("node:util")
const { chromium } = require("playwright")
const os = require("node:os")
const { ProjectDatabase, hashBytes, validateSnapshot } = require("../electron/project-database.cjs")
const { publishDatabase } = require("../electron/project-publication.cjs")
const { graphRows, sourceRows, diffRows } = require("../shared/project-rows.mjs")
const { startBrowserTrace } = require("./perf-trace.cjs")

const port = Number(process.env.RXNCANVAS_PERF_E2E_PORT || 5175)
const baseUrl = `http://127.0.0.1:${port}/`
const budgets = {
  maxRendererOpenMs: 2000,
  maxRafP95Ms: 33.4,
  maxLongFrames: 2,
  maxFrameMs: 100,
  maxFirstUpdateMs: 100,
  maxFirstCallbackMs: 100,
  maxCanvasLayoutReads: 4,
  maxSidebarLayoutCount: 80,
  maxSidebarRecalcStyleCount: 80,
}

async function main() {
  const { values } = parseArgs({ options: {
    help: { type: "boolean" },
    headed: { type: "boolean" },
    "project-state": { type: "string" },
    nodes: { type: "string" },
    "idle-ms": { type: "string" },
    "drag-repeats": { type: "string" },
    "select-before-idle": { type: "boolean" },
  } })
  const projectStatePath = values["project-state"]
  const nodeCount = Number(values.nodes ?? 56)
  if (values.help) {
    console.log([
      "Run the Chromium production workbench performance smoke (build first).",
      "Optionally pass --project-state <path/to/.rxncanvas/project.json> to measure a real workspace.",
      "Real-workspace mode keeps project metadata and parsed results but uses empty source-file payloads.",
      "Pass --nodes <16..2000> to vary the synthetic graph size (default: 56).",
      "Pass --idle-ms <milliseconds> and --drag-repeats <count> to compare the first drag after idle with subsequent drags.",
      "--select-before-idle selects the drag target first to distinguish selection setup from idle recovery.",
      "--headed uses a visible Chromium window; the default smoke uses headless Chromium.",
      `URL: ${baseUrl}`,
      `Budgets: RAF p95 <= ${budgets.maxRafP95Ms} ms, long frames <= ${budgets.maxLongFrames},`,
      `sidebar LayoutCount <= ${budgets.maxSidebarLayoutCount},`,
      `RecalcStyleCount <= ${budgets.maxSidebarRecalcStyleCount}.`,
      `First transform update <= ${budgets.maxFirstUpdateMs} ms, drag/pan canvas layout reads <= ${budgets.maxCanvasLayoutReads}.`,
      `Input to first RAF callback <= ${budgets.maxFirstCallbackMs} ms.`,
    ].join("\n"))
    return
  }
  if (!Number.isInteger(nodeCount) || nodeCount < 16 || nodeCount > 2000 || (projectStatePath && values.nodes)) {
    throw new Error("--nodes requires an integer from 16 to 2000 and cannot be combined with --project-state.")
  }

  const server = startServer()
  try {
    await waitForServer(server)
    const browser = await chromium.launch({ headless: !values.headed })
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      try {
        const page = await context.newPage()
        const consoleErrors = []
        page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`))
        page.on("console", (message) => {
          if (message.type() === "error") consoleErrors.push(`console: ${message.text()}`)
        })
        await page.goto(baseUrl, { waitUntil: "networkidle" })
        await page.getByRole("button", { name: "Collapse project sidebar" }).or(
          page.getByRole("button", { name: "Expand project sidebar" }),
        ).first().waitFor()

        const projectContent = projectStatePath
          ? fs.readFileSync(path.resolve(projectStatePath), "utf8")
          : null
        const fixture = projectContent ? JSON.parse(projectContent) : syntheticProjectFixture(nodeCount)
        const projectJson = projectContent ?? JSON.stringify(fixture)
        const files = fixture.files
        const activeCanvas = fixture.canvases.find((canvas) => canvas.id === fixture.activeCanvasId)
          ?? fixture.canvases[0]
        const nodes = activeCanvas?.nodes ?? []
        const edges = activeCanvas?.edges ?? []
        if (nodes.length === 0) throw new Error("Workspace opening benchmark requires a non-empty active canvas.")
        const sourcePayload = Buffer.from(projectStatePath ? "" : syntheticSourcePayload())
        const projectArchive = await createProjectDocument(projectJson, sourcePayload)
        await page.evaluate((expectedNodeCount) => {
          const state = {
            startedAt: performance.now(),
            firstNodeDomMs: null,
            observer: null,
          }
          state.observer = new MutationObserver(() => {
            if (document.querySelectorAll(".reaction-node").length !== expectedNodeCount) return
            state.firstNodeDomMs = performance.now() - state.startedAt
            state.observer.disconnect()
          })
          state.observer.observe(document.body, { childList: true, subtree: true })
          window.__rxncanvasWorkspaceOpenPerf = state
        }, nodes.length)
        await page.getByLabel("Open project package", { exact: true }).setInputFiles({
          name: `${fixture.project.label}.rxncanvas`, mimeType: "application/vnd.sqlite3", buffer: Buffer.from(projectArchive.bytes),
        })
        await page.waitForFunction((expectedNodeCount) => (
          document.querySelectorAll(".reaction-node").length === expectedNodeCount
        ), nodes.length, { timeout: 30_000 })
        const workspaceOpen = await page.evaluate(async () => {
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          const state = window.__rxncanvasWorkspaceOpenPerf
          state.observer.disconnect()
          return {
            firstNodeDomMs: state.firstNodeDomMs === null ? null : Number(state.firstNodeDomMs.toFixed(1)),
            readyAfterTwoFramesMs: Number((performance.now() - state.startedAt).toFixed(1)),
          }
        })
        if (await page.locator(".reaction-node").count() !== nodes.length) throw new Error("Workspace node count changed during restore.")

        const tracePath = process.env.RXNCANVAS_PERF_TRACE_DIR
          ? path.resolve(process.env.RXNCANVAS_PERF_TRACE_DIR, "browser.json") : null
        const stopTrace = tracePath ? await startBrowserTrace(browser, tracePath) : null
        let interactions
        try {
          interactions = await measureCanvasInteractions(page, interactionOptions(values))
        } finally {
          if (stopTrace) await stopTrace()
        }
        const metrics = {
          workspaceOpen,
          ...interactions,
          fixture: {
            project: fixture.project.label,
            nodes: nodes.length,
            edges: edges.length,
            barriers: activeCanvas?.barriers?.length ?? 0,
            canvases: fixture.canvases.length,
            files: files.length,
            projectJsonBytes: Buffer.byteLength(projectJson),
            archiveBytes: projectArchive.bytes.byteLength,
            sourcePayloadBytes: projectArchive.sourcePayloadBytes,
            sourceMode: projectStatePath ? "empty placeholders" : "synthetic preview",
          },
          budgets,
          tracePath,
          headless: !values.headed,
          consoleErrors,
        }
        console.log(JSON.stringify(metrics, null, 2))
        assertBudgets(metrics)
      } finally {
        await context.close()
      }
    } finally {
      await browser.close()
    }
  } finally {
    await stopServer(server)
  }
}

function interactionOptions(values) {
  const idleMs = Number(values["idle-ms"] ?? 1500)
  const dragRepeats = Number(values["drag-repeats"] ?? 1)
  if (!Number.isSafeInteger(idleMs) || idleMs < 0 || idleMs > 3_600_000) throw new Error("--idle-ms must be from 0 to 3600000.")
  if (!Number.isSafeInteger(dragRepeats) || dragRepeats < 1 || dragRepeats > 100) throw new Error("--drag-repeats must be from 1 to 100.")
  return { idleMs, dragRepeats, selectBeforeIdle: values["select-before-idle"] ?? false }
}

async function measureCanvasInteractions(page, { idleMs = 1500, dragRepeats = 1, selectBeforeIdle = false } = {}) {
  // Initial SVG measuring surfaces must not be charged to sidebar or input work.
  const depictionWaitStarted = performance.now()
  await page.waitForFunction(() => !document.querySelector("[data-depiction-pending]"), undefined, { timeout: 60_000 })
  const depictions = {
    waitMs: Number((performance.now() - depictionWaitStarted).toFixed(1)),
    readySinceOpenMs: await page.evaluate(() => {
      const startedAt = window.__rxncanvasWorkspaceOpenPerf?.startedAt
      return typeof startedAt === "number" ? Number((performance.now() - startedAt).toFixed(1)) : null
    }),
  }
  const expandSidebar = page.getByRole("button", { name: "Expand project sidebar", exact: true })
  if (await expandSidebar.count()) {
    await expandSidebar.click()
    await page.waitForTimeout(350)
  }
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send("Performance.enable", { timeDomain: "timeTicks" })
    const beforeSidebar = await readMetrics(cdp)
    await page.getByRole("button", { name: "Collapse project sidebar", exact: true }).click()
    await page.waitForTimeout(350)
    const afterSidebar = await readMetrics(cdp)
    const canvasSize = await page.locator(".canvas-surface").evaluate((surface) => ({
      width: surface.clientWidth, height: surface.clientHeight,
    }))

    const nodeIndex = await page.locator(".reaction-node").evaluateAll((nodes) => nodes.findIndex((node) => {
      const rect = node.getBoundingClientRect()
      const x = rect.x + rect.width / 2
      const y = rect.y + rect.height / 2
      const hit = document.elementFromPoint(x, y)
      return hit?.closest(".reaction-node") === node && !hit.closest("button, input, select, textarea, [contenteditable]")
    }))
    if (nodeIndex < 0) throw new Error("No unobstructed node center is visible. Save a viewport with a visible node before measuring.")
    const node = page.locator(".reaction-node").nth(nodeIndex)
    let initialBox = await node.boundingBox()
    if (!initialBox) throw new Error("Could not locate a visible reaction node for the drag measurement.")
    await page.mouse.move(initialBox.x + initialBox.width / 2, initialBox.y + initialBox.height / 2)
    if (selectBeforeIdle) {
      await page.mouse.down()
      await page.mouse.up()
      await delay(350)
      if (!await node.evaluate((element) => element.classList.contains("is-selected"))) throw new Error("Idle drag target was not selected.")
      initialBox = await node.boundingBox()
      if (!initialBox) throw new Error("Selected drag target disappeared.")
      await page.mouse.move(initialBox.x + initialBox.width / 2, initialBox.y + initialBox.height / 2)
    }
    await page.evaluate(startInputMeasurement, { selector: ".reaction-node", index: nodeIndex, label: "drag-1" })
    await page.evaluate(startFrameMeasurement)
    const initialDurations = await readMetrics(cdp)
    const visibilityBefore = await page.evaluate(() => ({ visible: document.visibilityState, focused: document.hasFocus() }))
    const idleStarted = performance.now()
    if (idleMs >= 60_000) console.error(`Idling for ${idleMs / 1000} s before the first drag.`)
    await delay(idleMs)
    const idle = {
      requestedMs: idleMs, elapsedMs: performance.now() - idleStarted,
      before: visibilityBefore, selectBeforeIdle,
    }
    const drags = []
    for (let repeat = 0; repeat < dragRepeats; repeat++) {
      const box = repeat === 0 ? initialBox : await node.boundingBox()
      if (!box) throw new Error("Could not locate a visible reaction node for the drag measurement.")
      const startX = box.x + box.width / 2
      const startY = box.y + box.height / 2
      const direction = repeat % 2 ? -1 : 1
      const before = repeat === 0 ? initialDurations : await readMetrics(cdp)
      if (repeat > 0) {
        await page.mouse.move(startX, startY)
        await page.evaluate(startFrameMeasurement)
        await page.evaluate(startInputMeasurement, { selector: ".reaction-node", index: nodeIndex, label: `drag-${repeat + 1}` })
      }
      await page.mouse.down()
      for (let step = 1; step <= 80; step += 1) {
        await page.mouse.move(startX + direction * step * 2, startY + direction * step * 0.4)
        await delay(8)
      }
      await page.mouse.up()
      await page.waitForTimeout(120)
      const raf = await page.evaluate(stopFrameMeasurement)
      const input = await page.evaluate(stopInputMeasurement)
      const durations = durationDelta(before, await readMetrics(cdp))
      const finalBox = await node.boundingBox()
      if (!finalBox || Math.hypot(finalBox.x - box.x, finalBox.y - box.y) < 1) {
        throw new Error("Drag measurement did not move the reaction node.")
      }
      drags.push({ raf, input, durations, durationsIncludeIdle: repeat === 0 })
    }

    const pan = []
    const surface = await page.locator(".canvas-surface").boundingBox()
    if (!surface) throw new Error("Missing canvas surface.")
    await page.mouse.move(surface.x + surface.width * 0.7, surface.y + surface.height * 0.6)
    for (const [direction, intervalMs] of [[1, 8], [-1, 90]]) {
      await page.waitForTimeout(1500)
      const before = await page.locator(".canvas-world").evaluate((world) => world.style.transform)
      const beforeDurations = await readMetrics(cdp)
      await page.evaluate(startFrameMeasurement)
      await page.evaluate(startInputMeasurement, { selector: ".canvas-world", label: `pan-${intervalMs}` })
      for (let step = 0; step < 50; step++) {
        await page.mouse.wheel(direction * 3, direction * 2)
        await delay(intervalMs)
      }
      await page.waitForTimeout(120)
      const raf = await page.evaluate(stopFrameMeasurement)
      const input = await page.evaluate(stopInputMeasurement)
      const after = await page.locator(".canvas-world").evaluate((world) => world.style.transform)
      const readY = (transform) => Number(/translate\([^,]+,\s*([-\d.]+)px\)/.exec(transform)?.[1])
      if (!(direction * (readY(after) - readY(before)) < 0)) throw new Error("Wheel pan moved in the wrong direction.")
      pan.push({ direction, intervalMs, raf, input, durations: durationDelta(beforeDurations, await readMetrics(cdp)) })
    }
    await page.waitForTimeout(1500)
    const scaleBefore = await page.locator(".canvas-world").evaluate((world) => world.style.transform)
    const beforeZoomDurations = await readMetrics(cdp)
    await page.evaluate(startFrameMeasurement)
    await page.evaluate(startInputMeasurement, { selector: ".canvas-world", label: "zoom" })
    const wheelEvents = 40
    await page.keyboard.down("Control")
    try {
      for (let step = 0; step < wheelEvents; step++) {
        await page.mouse.wheel(0, -3)
        await delay(8)
      }
    } finally {
      await page.keyboard.up("Control")
    }
    await page.waitForTimeout(120)
    const zoom = {
      wheelEvents,
      raf: await page.evaluate(stopFrameMeasurement),
      input: await page.evaluate(stopInputMeasurement),
      durations: durationDelta(beforeZoomDurations, await readMetrics(cdp)),
    }
    const scaleAfter = await page.locator(".canvas-world").evaluate((world) => world.style.transform)
    const readScale = (transform) => Number(/scale\(([\d.]+)\)/.exec(transform)?.[1])
    if (!(readScale(scaleAfter) > readScale(scaleBefore))) throw new Error("Zoom input did not increase the canvas scale.")
    return {
      raf: drags[0].raf, dragInput: drags[0].input,
      dragDurations: drags[0].durations, dragDurationsIncludeIdle: true, durationTimeDomain: "timeTicks",
      repeatedDrags: drags.slice(1), idle, pan, zoom, canvasSize,
      depictions,
      sidebar: {
        layoutCount: metricDelta(beforeSidebar, afterSidebar, "LayoutCount"),
        recalcStyleCount: metricDelta(beforeSidebar, afterSidebar, "RecalcStyleCount"),
      },
    }
  } finally {
    await cdp.detach()
  }
}

function syntheticSourcePayload() {
  return "Synthetic calculation output for the performance fixture.\n".repeat(1200)
}

function syntheticProjectFixture(nodeCount = 56) {
  const pathNodeCount = nodeCount - Math.floor(nodeCount / 7)
  const nodes = Array.from({ length: nodeCount }, (_, index) => ({
    id: `perf-node-${index}`, label: index === 0 ? "Drag target" : `Structure ${index}`,
    formula: "H2", kind: "intermediate", method: "test", solvent: "none",
    energyGas: -1 + index * 0.001, energySolution: -1 + index * 0.001,
    energyUnit: "hartree", position: { x: (index % 8) * 260, y: Math.floor(index / 8) * 230 },
    ...(index >= pathNodeCount ? { pathRole: "participant" } : {}),
  }))
  const edges = Array.from({ length: pathNodeCount - 1 }, (_, index) => ({
    id: `perf-edge-${index}`, sourceId: nodes[index].id, targetId: nodes[index + 1].id, stepRole: "path", label: "",
  }))
  for (let index = pathNodeCount; index < nodes.length; index++) edges.push({
    id: `perf-addition-${index}`, sourceId: nodes[index].id, targetId: nodes[index - pathNodeCount + 1].id,
    stepRole: "addition", pathEdgeId: edges[index - pathNodeCount].id, label: "Addition",
  })
  const preview = syntheticSourcePayload()
  const files = Array.from({ length: 148 }, (_, index) => ({
    id: `perf-source-${index}`, name: `calculation-${index}.log`, kind: "Gaussian",
    size: preview.length, status: "staged", preview, storedPath: `sources/calculation-${index}.log`,
  }))
  return {
    schemaVersion: 2,
    packageKind: "rxncanvas-project",
    project: { id: "perf", label: "Performance test", meta: "open" },
    files,
    canvases: [{
      id: "canvas-1", label: "Performance test",
      nodes, edges,
      barriers: Array.from({ length: Math.min(5, Math.ceil((pathNodeCount - 1) / 8)) }, (_, index) => ({
        id: `perf-barrier-${index}`, sourceId: nodes[index * 8].id, targetId: nodes[index * 8 + 1].id, label: "Barrier",
      })),
      viewport: { x: 100, y: 120, zoom: 0.65 },
      selectedNodeIds: [], selectedEdgeIds: [], selectedBarrierIds: [],
    }],
    activeCanvasId: "canvas-1", savedAt: "2026-11-09T00:00:00.000Z",
  }
}

async function createProjectDocument(projectContent, sourcePayload) {
  const project = JSON.parse(projectContent)
  if (!Array.isArray(project.files) || !Array.isArray(project.canvases) || !project.project?.id) {
    throw new Error("Project state must include project metadata, files, and canvases.")
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-render-fixture-"))
  const database = new ProjectDatabase(root)
  try {
    const original = path.join(root, "raw")
    fs.writeFileSync(original, sourcePayload)
    const sources = []
    for (const [position, file] of project.files.entries()) {
      const staged = await database.stageBytes(original)
      await database.stageRows(staged.token, sourceRows({ ...file, size: staged.size, checksum: staged.checksum, parseChecksum: staged.checksum }, position).rows)
      sources.push({ id: file.id, position, sha256: staged.checksum.slice(7) })
    }
    const images = []
    for (const canvas of project.canvases) for (const annotation of [...(canvas.annotations ?? []), ...(canvas.comparisonAnnotations ?? [])]) {
      if (annotation.type !== "image") continue
      const match = /^data:(image\/(png|jpeg|webp|gif));base64,(.+)$/.exec(annotation.dataUrl)
      if (!match) throw new Error("Unsupported fixture image")
      const bytes = Buffer.from(match[3], "base64")
      annotation.imageFile = `images/${hashBytes(bytes)}.${match[2]}`
      annotation.imageMediaType = match[1]
      images.push({ name: annotation.imageFile, bytes })
    }
    database.apply({ tables: diffRows(undefined, graphRows(project)), sources, images })
    const target = path.join(root, "fixture.rxncanvas")
    await publishDatabase(database.db, target, null, validateSnapshot)
    return { bytes: fs.readFileSync(target), sourcePayloadBytes: sourcePayload.byteLength * project.files.length }
  } finally {
    database.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
}

function startInputMeasurement({ selector, index = 0, label }) {
  const target = document.querySelectorAll(selector)[index]
  const canvas = document.querySelector(".canvas-surface")
  const originalTransform = target.style.transform
  const state = { firstInput: null, firstUpdateMs: null, layoutReads: 0, label }
  window.__rxncanvasInputPerf = state
  state.onInput = (event) => {
    if (state.firstInput !== null) return
    state.firstInput = event.timeStamp
    state.visibility = { visible: document.visibilityState, focused: document.hasFocus() }
    performance.mark(`rxncanvas:${label}:start`, { startTime: event.timeStamp })
  }
  canvas.addEventListener("pointerdown", state.onInput, true)
  canvas.addEventListener("wheel", state.onInput, true)
  state.originalRect = Element.prototype.getBoundingClientRect
  Element.prototype.getBoundingClientRect = function (...args) {
    if (this === canvas) state.layoutReads++
    return state.originalRect.apply(this, args)
  }
  state.observer = new MutationObserver(() => {
    if (state.firstInput !== null && state.firstUpdateMs === null && target.style.transform !== originalTransform) {
      state.firstUpdateMs = performance.now() - state.firstInput
    }
  })
  state.observer.observe(target, { attributes: true, attributeFilter: ["style"] })
}

function stopInputMeasurement() {
  const state = window.__rxncanvasInputPerf
  const canvas = document.querySelector(".canvas-surface")
  state.observer.disconnect()
  canvas.removeEventListener("pointerdown", state.onInput, true)
  canvas.removeEventListener("wheel", state.onInput, true)
  Element.prototype.getBoundingClientRect = state.originalRect
  const end = performance.now()
  if (state.firstInput !== null) performance.measure(`rxncanvas:${state.label}`, { start: state.firstInput, end })
  const commits = performance.getEntriesByName("rxncanvas:react")
  const react = commits.length ? commits
    .filter((entry) => entry.detail.commitTime >= state.firstInput && entry.detail.commitTime <= end)
    .map((entry) => entry.detail) : null
  return { firstUpdateMs: state.firstUpdateMs, layoutReads: state.layoutReads, visibility: state.visibility, react }
}

function startFrameMeasurement() {
  const state = { frame: null, lastRaf: null, startedAt: null, firstCallbackMs: null, intervals: [], longTasks: [], longAnimationFrames: [], observers: [] }
  window.__rxncanvasPerf = state
  // Input events may be sparse even while the browser keeps rendering frames.
  function sample(timestamp) {
    if (state.firstCallbackMs === null) state.firstCallbackMs = performance.now() - state.startedAt
    if (state.lastRaf !== null) state.intervals.push(timestamp - state.lastRaf)
    state.lastRaf = timestamp
    state.frame = window.requestAnimationFrame(sample)
  }
  state.onInput = (event) => {
    if (state.startedAt !== null) return
    state.startedAt = event.timeStamp
    state.frame = window.requestAnimationFrame(sample)
  }
  const canvas = document.querySelector(".canvas-surface")
  canvas.addEventListener("pointerdown", state.onInput, true)
  canvas.addEventListener("wheel", state.onInput, true)
  if (typeof PerformanceObserver !== "undefined") {
    for (const type of ["longtask", "long-animation-frame"]) {
      if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue
      const record = (entries) => {
        for (const entry of entries) {
          if (type === "longtask") state.longTasks.push({ startTime: entry.startTime, duration: entry.duration })
          else state.longAnimationFrames.push({
            startTime: entry.startTime, duration: entry.duration, blockingDuration: entry.blockingDuration,
            renderStart: entry.renderStart, styleAndLayoutStart: entry.styleAndLayoutStart,
            scripts: entry.scripts.map((script) => ({
              duration: script.duration, invoker: script.invoker, sourceURL: script.sourceURL,
              sourceFunctionName: script.sourceFunctionName, forcedStyleAndLayoutDuration: script.forcedStyleAndLayoutDuration,
            })),
          })
        }
      }
      const observer = new PerformanceObserver((list) => record(list.getEntries()))
      observer.observe({ type })
      state.observers.push({ observer, record })
    }
  }
}

function stopFrameMeasurement() {
  const state = window.__rxncanvasPerf
  const endedAt = performance.now()
  window.cancelAnimationFrame(state.frame)
  const canvas = document.querySelector(".canvas-surface")
  canvas.removeEventListener("pointerdown", state.onInput, true)
  canvas.removeEventListener("wheel", state.onInput, true)
  for (const { observer, record } of state.observers) {
    record(observer.takeRecords())
    observer.disconnect()
  }
  const overlaps = (entry) => state.startedAt !== null
    && entry.startTime < endedAt && entry.startTime + entry.duration > state.startedAt
  const ordered = state.intervals.slice().sort((a, b) => a - b)
  const p95Index = Math.min(ordered.length - 1, Math.ceil(ordered.length * 0.95) - 1)
  return {
    frameCount: ordered.length,
    firstCallbackMs: state.firstCallbackMs,
    minIntervalMs: ordered.length ? Number(ordered[0].toFixed(3)) : null,
    medianIntervalMs: ordered.length ? Number(ordered[Math.floor(ordered.length / 2)].toFixed(3)) : null,
    p95IntervalMs: ordered.length ? Number(ordered[p95Index].toFixed(3)) : null,
    maxIntervalMs: ordered.length ? Number(ordered[ordered.length - 1].toFixed(3)) : null,
    longFrameCount: ordered.filter((interval) => interval > 50).length,
    longTasks: state.longTasks.filter(overlaps),
    longAnimationFrames: state.longAnimationFrames.filter(overlaps),
  }
}

function startServer() {
  const vite = path.join(path.dirname(require.resolve("vite/package.json")), "bin/vite.js")
  const server = spawn(process.execPath, [
    vite, "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort",
    ...(process.env.RXNCANVAS_PERF_DIST ? ["--outDir", process.env.RXNCANVAS_PERF_DIST] : []),
  ], {
    cwd: path.resolve(__dirname, ".."),
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  })
  server.ready = false
  server.output = ""
  for (const output of [server.stdout, server.stderr]) output.on("data", (chunk) => {
    server.output = (server.output + chunk).slice(-8192)
    if (stripVTControlCharacters(server.output).includes(baseUrl)) server.ready = true
  })
  return server
}

async function waitForServer(server) {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(baseUrl)
      if (server.ready && response.ok) return
    } catch {}
    if (server.exitCode !== null) throw new Error(`Performance server exited: ${server.output}`)
    await delay(100)
  }
  throw new Error(`Performance server did not start at ${baseUrl}: ${server.output}`)
}

async function stopServer(server) {
  if (server.exitCode !== null || server.signalCode !== null) return
  server.kill("SIGTERM")
  await Promise.race([
    new Promise((resolve) => server.once("exit", resolve)),
    delay(5_000),
  ])
  if (server.exitCode === null && server.signalCode === null) server.kill("SIGKILL")
}

async function readMetrics(cdp) {
  const response = await cdp.send("Performance.getMetrics")
  return Object.fromEntries(response.metrics.map(({ name, value }) => [name, value]))
}

function metricDelta(before, after, name) {
  if (!(name in before) || !(name in after)) return null
  return Math.max(0, Math.round(after[name] - before[name]))
}

function durationDelta(before, after) {
  return Object.fromEntries(["ScriptDuration", "LayoutDuration", "RecalcStyleDuration", "TaskDuration"]
    .map((name) => [name, (after[name] - before[name]) * 1000]))
}

function assertBudgets(metrics) {
  const failures = []
  if (metrics.workspaceOpen && (!Number.isFinite(metrics.workspaceOpen.readyAfterTwoFramesMs)
    || metrics.workspaceOpen.readyAfterTwoFramesMs > budgets.maxRendererOpenMs)) {
    failures.push(`renderer open ${metrics.workspaceOpen.readyAfterTwoFramesMs ?? "missing"} ms > ${budgets.maxRendererOpenMs} ms`)
  }
  if (metrics.consoleErrors.length > 0) failures.push(`browser console errors: ${metrics.consoleErrors.join("; ")}`)
  for (const [label, input] of [
    ["drag", metrics.dragInput],
    ...(metrics.repeatedDrags || []).map((drag, index) => [`drag ${index + 2}`, drag.input]),
    ...(metrics.pan || []).map((pan) => [`pan ${pan.direction}`, pan.input]),
    ...(metrics.zoom ? [["zoom", metrics.zoom.input]] : []),
  ]) {
    if (!input) continue
    if (input.firstUpdateMs === null || input.firstUpdateMs > budgets.maxFirstUpdateMs) {
      failures.push(`${label} first update ${input.firstUpdateMs ?? "missing"} ms > ${budgets.maxFirstUpdateMs} ms`)
    }
    const maxLayoutReads = label === "zoom" ? metrics.zoom.wheelEvents : budgets.maxCanvasLayoutReads
    if (input.layoutReads > maxLayoutReads) {
      failures.push(`${label} canvas layout reads ${input.layoutReads} > ${maxLayoutReads}`)
    }
  }
  for (const [label, raf] of [
    ["drag", metrics.raf],
    ...(metrics.repeatedDrags || []).map((drag, index) => [`drag ${index + 2}`, drag.raf]),
    ...(metrics.pan || []).map((pan) => [`pan ${pan.direction}`, pan.raf]),
    ...(metrics.zoom ? [["zoom", metrics.zoom.raf]] : []),
  ]) {
    if (!Number.isFinite(raf.firstCallbackMs) || raf.firstCallbackMs > budgets.maxFirstCallbackMs) {
      failures.push(`${label} first RAF callback ${raf.firstCallbackMs ?? "missing"} ms > ${budgets.maxFirstCallbackMs} ms`)
    }
    if (!raf.frameCount) failures.push(`${label} RAF measurement captured no frames.`)
    if (raf.p95IntervalMs === null || raf.p95IntervalMs > budgets.maxRafP95Ms) {
      failures.push(`${label} RAF p95 interval ${raf.p95IntervalMs ?? "missing"} ms > ${budgets.maxRafP95Ms} ms`)
    }
    if (raf.longFrameCount > budgets.maxLongFrames) failures.push(`${label} long frames ${raf.longFrameCount} > ${budgets.maxLongFrames}`)
    if (raf.maxIntervalMs > budgets.maxFrameMs) failures.push(`${label} frame ${raf.maxIntervalMs} ms > ${budgets.maxFrameMs} ms`)
  }
  if (metrics.sidebar.layoutCount === null || metrics.sidebar.layoutCount > budgets.maxSidebarLayoutCount) {
    failures.push(`sidebar LayoutCount ${metrics.sidebar.layoutCount ?? "missing"} > ${budgets.maxSidebarLayoutCount}`)
  }
  if (metrics.sidebar.recalcStyleCount === null || metrics.sidebar.recalcStyleCount > budgets.maxSidebarRecalcStyleCount) {
    failures.push(`sidebar RecalcStyleCount ${metrics.sidebar.recalcStyleCount ?? "missing"} > ${budgets.maxSidebarRecalcStyleCount}`)
  }
  if (failures.length > 0) throw new Error(failures.join("\n"))
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}

module.exports = { createProjectDocument, syntheticProjectFixture, syntheticSourcePayload, interactionOptions, measureCanvasInteractions, startFrameMeasurement, stopFrameMeasurement, assertBudgets }
