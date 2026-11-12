const fs = require("node:fs")
const path = require("node:path")
const { spawn } = require("node:child_process")
const { setTimeout: delay } = require("node:timers/promises")
const { chromium } = require("playwright")
const { strToU8, zipSync } = require("fflate")

const port = Number(process.env.RXNCANVAS_PERF_E2E_PORT || 5175)
const baseUrl = `http://127.0.0.1:${port}/`
const budgets = {
  maxRendererOpenMs: 2000,
  maxRafP95Ms: 33.4,
  maxLongFrames: 2,
  maxFrameMs: 100,
  maxFirstUpdateMs: 100,
  maxCanvasLayoutReads: 4,
  maxSidebarLayoutCount: 80,
  maxSidebarRecalcStyleCount: 80,
}

async function main() {
  const projectStateIndex = process.argv.indexOf("--project-state")
  const projectStatePath = projectStateIndex >= 0 ? process.argv[projectStateIndex + 1] : null
  const nodeCountIndex = process.argv.indexOf("--nodes")
  const nodeCount = nodeCountIndex >= 0 ? Number(process.argv[nodeCountIndex + 1]) : 56
  if (process.argv.includes("--help")) {
    console.log([
      "Run the Chromium production workbench performance smoke (build first).",
      "Optionally pass --project-state <path/to/.rxncanvas/project.json> to measure a real workspace.",
      "Real-workspace mode keeps project metadata and parsed results but uses empty source-file payloads.",
      "Pass --nodes <16..2000> to vary the synthetic graph size (default: 56).",
      `URL: ${baseUrl}`,
      `Budgets: RAF p95 <= ${budgets.maxRafP95Ms} ms, long frames <= ${budgets.maxLongFrames},`,
      `sidebar LayoutCount <= ${budgets.maxSidebarLayoutCount},`,
      `RecalcStyleCount <= ${budgets.maxSidebarRecalcStyleCount}.`,
      `First transform update <= ${budgets.maxFirstUpdateMs} ms, drag/pan canvas layout reads <= ${budgets.maxCanvasLayoutReads}.`,
    ].join("\n"))
    return
  }
  if (projectStateIndex >= 0 && !projectStatePath) {
    throw new Error("--project-state requires a project.json path.")
  }
  if (!Number.isInteger(nodeCount) || nodeCount < 16 || nodeCount > 2000 || (projectStatePath && nodeCountIndex >= 0)) {
    throw new Error("--nodes requires an integer from 16 to 2000 and cannot be combined with --project-state.")
  }

  const server = startServer()
  try {
    await waitForServer(server)
    const browser = await chromium.launch({ headless: true })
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
        const sourcePayload = strToU8(projectStatePath ? "" : syntheticSourcePayload())
        const projectArchive = createProjectArchive(projectJson, sourcePayload)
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
          name: `${fixture.project.label}.rxncanvas`, mimeType: "application/zip", buffer: Buffer.from(projectArchive.bytes),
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

        const interactions = await measureCanvasInteractions(page)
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

async function measureCanvasInteractions(page) {
  const expandSidebar = page.getByRole("button", { name: "Expand project sidebar", exact: true })
  if (await expandSidebar.count()) {
    await expandSidebar.click()
    await page.waitForTimeout(350)
  }
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send("Performance.enable")
    const beforeSidebar = await readMetrics(cdp)
    await page.getByRole("button", { name: "Collapse project sidebar", exact: true }).click()
    await page.waitForTimeout(350)
    const afterSidebar = await readMetrics(cdp)
    const canvasSize = await page.locator(".canvas-surface").evaluate((surface) => ({
      width: surface.clientWidth, height: surface.clientHeight,
    }))

    await page.waitForTimeout(1500)
    const nodeIndex = await page.locator(".reaction-node").evaluateAll((nodes) => nodes.findIndex((node) => {
      const rect = node.getBoundingClientRect()
      const x = rect.x + rect.width / 2
      const y = rect.y + rect.height / 2
      const hit = document.elementFromPoint(x, y)
      return hit?.closest(".reaction-node") === node && !hit.closest("button, input, select, textarea, [contenteditable]")
    }))
    if (nodeIndex < 0) throw new Error("No unobstructed node center is visible. Save a viewport with a visible node before measuring.")
    const node = page.locator(".reaction-node").nth(nodeIndex)
    const box = await node.boundingBox()
    if (!box) throw new Error("Could not locate a visible reaction node for the drag measurement.")
    const startX = box.x + box.width / 2
    const startY = box.y + box.height / 2
    await page.mouse.move(startX, startY)
    await page.evaluate(startFrameMeasurement)
    await page.evaluate(startInputMeasurement, { selector: ".reaction-node", index: nodeIndex })
    await page.mouse.down()
    for (let step = 1; step <= 80; step += 1) {
      await page.mouse.move(startX + step * 2, startY + step * 0.4)
      await delay(8)
    }
    await page.mouse.up()
    await page.waitForTimeout(120)
    const drag = await page.evaluate(stopFrameMeasurement)
    const dragInput = await page.evaluate(stopInputMeasurement)
    const finalBox = await node.boundingBox()
    if (!finalBox || Math.hypot(finalBox.x - box.x, finalBox.y - box.y) < 1) {
      throw new Error("Drag measurement did not move the reaction node.")
    }

    const pan = []
    const surface = await page.locator(".canvas-surface").boundingBox()
    if (!surface) throw new Error("Missing canvas surface.")
    await page.mouse.move(surface.x + surface.width * 0.7, surface.y + surface.height * 0.6)
    for (const [direction, intervalMs] of [[1, 8], [-1, 90]]) {
      await page.waitForTimeout(1500)
      const before = await page.locator(".canvas-world").evaluate((world) => world.style.transform)
      await page.evaluate(startFrameMeasurement)
      await page.evaluate(startInputMeasurement, { selector: ".canvas-world" })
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
      pan.push({ direction, intervalMs, raf, input })
    }
    await page.waitForTimeout(1500)
    const scaleBefore = await page.locator(".canvas-world").evaluate((world) => world.style.transform)
    await page.evaluate(startFrameMeasurement)
    await page.evaluate(startInputMeasurement, { selector: ".canvas-world" })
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
    }
    const scaleAfter = await page.locator(".canvas-world").evaluate((world) => world.style.transform)
    const readScale = (transform) => Number(/scale\(([\d.]+)\)/.exec(transform)?.[1])
    if (!(readScale(scaleAfter) > readScale(scaleBefore))) throw new Error("Zoom input did not increase the canvas scale.")
    return {
      raf: drag, dragInput, pan, zoom, canvasSize,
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

function createProjectArchive(projectContent, sourcePayload) {
  const project = JSON.parse(projectContent)
  if (!Array.isArray(project.files) || !Array.isArray(project.canvases) || !project.project?.id) {
    throw new Error("Project state must include project metadata, files, and canvases.")
  }
  const paths = new Set()
  const sourceEntries = Object.create(null)
  for (const file of project.files) {
    const storedPath = file.storedPath
    if (typeof storedPath !== "string" || !storedPath.startsWith("sources/")
      || storedPath.split("/").some((part) => !part || part === "." || part === "..")
      || storedPath.includes("\\") || storedPath.includes("\0")) {
      throw new Error(`Project source path is not safe for the benchmark archive: ${String(storedPath)}`)
    }
    const key = storedPath.toLowerCase()
    if (paths.has(key)) throw new Error(`Project contains a duplicate source path: ${storedPath}`)
    paths.add(key)
    sourceEntries[storedPath] = sourcePayload
  }
  const entries = {
    ".rxncanvas/project.json": strToU8(projectContent),
    ".rxncanvas/manifest.json": strToU8(JSON.stringify({
      schemaVersion: 1,
      projectId: project.project.id,
      files: project.files.map(({ id, name, storedPath, size, checksum }) => ({
        id, name, path: storedPath, size, checksum,
      })),
    })),
    ...sourceEntries,
  }
  return {
    bytes: zipSync(entries),
    sourcePayloadBytes: sourcePayload.byteLength * project.files.length,
  }
}

function startInputMeasurement({ selector, index = 0 }) {
  const target = document.querySelectorAll(selector)[index]
  const canvas = document.querySelector(".canvas-surface")
  const originalTransform = target.style.transform
  const state = { firstInput: null, firstUpdateMs: null, layoutReads: 0 }
  window.__rxncanvasInputPerf = state
  state.onInput = () => { state.firstInput ??= performance.now() }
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
  return { firstUpdateMs: state.firstUpdateMs, layoutReads: state.layoutReads }
}

function startFrameMeasurement() {
  const state = { frame: null, lastRaf: null, intervals: [] }
  window.__rxncanvasPerf = state
  // Input events may be sparse even while the browser keeps rendering frames.
  function sample(timestamp) {
    if (state.lastRaf !== null) state.intervals.push(timestamp - state.lastRaf)
    state.lastRaf = timestamp
    state.frame = window.requestAnimationFrame(sample)
  }
  state.frame = window.requestAnimationFrame(sample)
}

function stopFrameMeasurement() {
  const state = window.__rxncanvasPerf
  window.cancelAnimationFrame(state.frame)
  const ordered = state.intervals.slice().sort((a, b) => a - b)
  const p95Index = Math.min(ordered.length - 1, Math.ceil(ordered.length * 0.95) - 1)
  return {
    frameCount: ordered.length,
    minIntervalMs: ordered.length ? Number(ordered[0].toFixed(3)) : null,
    medianIntervalMs: ordered.length ? Number(ordered[Math.floor(ordered.length / 2)].toFixed(3)) : null,
    p95IntervalMs: ordered.length ? Number(ordered[p95Index].toFixed(3)) : null,
    maxIntervalMs: ordered.length ? Number(ordered[ordered.length - 1].toFixed(3)) : null,
    longFrameCount: ordered.filter((interval) => interval > 50).length,
  }
}

function startServer() {
  const vite = path.join(path.dirname(require.resolve("vite/package.json")), "bin/vite.js")
  const server = spawn(process.execPath, [vite, "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: path.resolve(__dirname, ".."),
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  })
  server.ready = false
  server.output = ""
  for (const output of [server.stdout, server.stderr]) output.on("data", (chunk) => {
    server.output = (server.output + chunk).slice(-8192)
    if (server.output.includes(baseUrl)) server.ready = true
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

function assertBudgets(metrics) {
  const failures = []
  if (metrics.workspaceOpen && (!Number.isFinite(metrics.workspaceOpen.readyAfterTwoFramesMs)
    || metrics.workspaceOpen.readyAfterTwoFramesMs > budgets.maxRendererOpenMs)) {
    failures.push(`renderer open ${metrics.workspaceOpen.readyAfterTwoFramesMs ?? "missing"} ms > ${budgets.maxRendererOpenMs} ms`)
  }
  if (metrics.consoleErrors.length > 0) failures.push(`browser console errors: ${metrics.consoleErrors.join("; ")}`)
  if (!metrics.raf.frameCount) failures.push("RAF drag measurement captured no frames.")
  if (metrics.raf.p95IntervalMs === null || metrics.raf.p95IntervalMs > budgets.maxRafP95Ms) {
    failures.push(`RAF p95 interval ${metrics.raf.p95IntervalMs ?? "missing"} ms > ${budgets.maxRafP95Ms} ms`)
  }
  if (metrics.raf.longFrameCount > budgets.maxLongFrames) {
    failures.push(`long frames ${metrics.raf.longFrameCount} > ${budgets.maxLongFrames}`)
  }
  if (metrics.raf.maxIntervalMs > budgets.maxFrameMs) failures.push(`drag frame ${metrics.raf.maxIntervalMs} ms > ${budgets.maxFrameMs} ms`)
  for (const [label, input] of [
    ["drag", metrics.dragInput],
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
    ...(metrics.pan || []).map((pan) => [`pan ${pan.direction}`, pan.raf]),
    ...(metrics.zoom ? [["zoom", metrics.zoom.raf]] : []),
  ]) {
    if (!raf.frameCount || raf.p95IntervalMs === null || raf.p95IntervalMs > budgets.maxRafP95Ms || raf.longFrameCount > budgets.maxLongFrames || raf.maxIntervalMs > budgets.maxFrameMs) {
      failures.push(`${label} exceeded frame budget: ${JSON.stringify(raf)}`)
    }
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

module.exports = { createProjectArchive, syntheticProjectFixture, syntheticSourcePayload, measureCanvasInteractions, startFrameMeasurement, stopFrameMeasurement, assertBudgets }
