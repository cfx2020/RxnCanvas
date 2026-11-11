const { spawn } = require("node:child_process")
const { setTimeout: delay } = require("node:timers/promises")
const { chromium } = require("playwright")
const { strToU8, zipSync } = require("fflate")

const port = Number(process.env.RXNCANVAS_PERF_E2E_PORT || 5175)
const baseUrl = `http://127.0.0.1:${port}/`
const budgets = {
  maxRafP95Ms: 33.4,
  maxLongFrames: 2,
  maxFrameMs: 100,
  maxFirstUpdateMs: 100,
  maxCanvasLayoutReads: 4,
  maxSidebarLayoutCount: 80,
  maxSidebarRecalcStyleCount: 80,
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log([
      "Run the Chromium production workbench performance smoke (build first).",
      `URL: ${baseUrl}`,
      `Budgets: RAF p95 <= ${budgets.maxRafP95Ms} ms, long frames <= ${budgets.maxLongFrames},`,
      `sidebar LayoutCount <= ${budgets.maxSidebarLayoutCount},`,
      `RecalcStyleCount <= ${budgets.maxSidebarRecalcStyleCount}.`,
      `56 nodes: first transform update <= ${budgets.maxFirstUpdateMs} ms, canvas layout reads <= ${budgets.maxCanvasLayoutReads}.`,
    ].join("\n"))
    return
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

        const nodes = Array.from({ length: 56 }, (_, index) => ({
          id: `perf-node-${index}`, label: index === 0 ? "Drag target" : `Structure ${index}`,
          formula: "H2", kind: "intermediate", method: "test", solvent: "none",
          energyGas: -1 + index * 0.001, energySolution: -1 + index * 0.001,
          energyUnit: "hartree", position: { x: (index % 8) * 260, y: Math.floor(index / 8) * 230 },
          ...(index >= 48 ? { pathRole: "participant" } : {}),
        }))
        const edges = Array.from({ length: 47 }, (_, index) => ({
          id: `perf-edge-${index}`, sourceId: nodes[index].id, targetId: nodes[index + 1].id, stepRole: "path", label: "",
        }))
        for (let index = 48; index < nodes.length; index++) edges.push({
          id: `perf-addition-${index}`, sourceId: nodes[index].id, targetId: nodes[index - 48 + 1].id,
          stepRole: "addition", pathEdgeId: edges[index - 48].id, label: "Addition",
        })
        const fixture = {
          schemaVersion: 2,
          packageKind: "rxncanvas-project",
          project: { id: "perf", label: "Performance test", meta: "open" },
          files: [],
          canvases: [{
            id: "canvas-1", label: "Performance test",
            nodes, edges,
            barriers: Array.from({ length: 5 }, (_, index) => ({
              id: `perf-barrier-${index}`, sourceId: nodes[index * 8].id, targetId: nodes[index * 8 + 1].id, label: "Barrier",
            })),
            viewport: { x: 100, y: 120, zoom: 0.65 },
            selectedNodeIds: [], selectedEdgeIds: [], selectedBarrierIds: [],
          }],
          activeCanvasId: "canvas-1", savedAt: "2026-11-09T00:00:00.000Z",
        }
        const projectContent = JSON.stringify(fixture)
        const projectArchive = zipSync({
          ".rxncanvas/project.json": strToU8(projectContent),
          ".rxncanvas/manifest.json": strToU8(JSON.stringify({ schemaVersion: 1, projectId: "perf", files: [] })),
        })
        await page.getByLabel("Open project package", { exact: true }).setInputFiles({
          name: "perf.rxncanvas", mimeType: "application/zip", buffer: Buffer.from(projectArchive),
        })
        await page.getByRole("button", { name: "Node Drag target", exact: true }).waitFor()
        if (await page.locator(".reaction-node").count() !== 56) throw new Error("Dense fixture did not load.")

        const cdp = await context.newCDPSession(page)
        await cdp.send("Performance.enable")
        const beforeSidebar = await readMetrics(cdp)
        const sidebarToggle = page.locator(
          'button[aria-label="Collapse project sidebar"], button[aria-label="Expand project sidebar"]',
        ).first()
        await sidebarToggle.click()
        await page.waitForTimeout(350)
        const afterSidebar = await readMetrics(cdp)

        const node = page.locator(".reaction-node").first()
        await node.scrollIntoViewIfNeeded()
        const box = await node.boundingBox()
        if (!box) throw new Error("Could not locate a visible reaction node for the drag measurement.")
        const startX = box.x + box.width / 2
        const startY = box.y + box.height / 2
        await page.mouse.move(startX, startY)
        await page.waitForTimeout(1500)
        await page.evaluate(startFrameMeasurement)
        await page.evaluate(startInputMeasurement, ".reaction-node")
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
        for (const direction of [1, -1]) {
          await page.waitForTimeout(1500)
          const before = await page.locator(".canvas-world").evaluate((world) => world.style.transform)
          await page.evaluate(startFrameMeasurement)
          await page.evaluate(startInputMeasurement, ".canvas-world")
          for (let step = 0; step < 80; step++) {
            await page.mouse.wheel(direction * 3, direction * 2)
            await delay(8)
          }
          await page.waitForTimeout(120)
          const raf = await page.evaluate(stopFrameMeasurement)
          const input = await page.evaluate(stopInputMeasurement)
          const after = await page.locator(".canvas-world").evaluate((world) => world.style.transform)
          const readY = (transform) => Number(/translate\([^,]+,\s*([-\d.]+)px\)/.exec(transform)?.[1])
          if (!(direction * (readY(after) - readY(before)) < 0)) throw new Error("Wheel pan moved in the wrong direction.")
          pan.push({ direction, raf, input })
        }
        const metrics = {
          raf: drag,
          dragInput,
          pan,
          fixture: { nodes: nodes.length, edges: edges.length, barriers: 5 },
          sidebar: {
            layoutCount: metricDelta(beforeSidebar, afterSidebar, "LayoutCount"),
            recalcStyleCount: metricDelta(beforeSidebar, afterSidebar, "RecalcStyleCount"),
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

function startInputMeasurement(selector) {
  const target = document.querySelector(selector)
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
  const path = require("node:path")
  const vite = path.join(path.dirname(require.resolve("vite/package.json")), "bin/vite.js")
  const server = spawn(process.execPath, [vite, "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: require("node:path").resolve(__dirname, ".."),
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
  ]) {
    if (!input) continue
    if (input.firstUpdateMs === null || input.firstUpdateMs > budgets.maxFirstUpdateMs) {
      failures.push(`${label} first update ${input.firstUpdateMs ?? "missing"} ms > ${budgets.maxFirstUpdateMs} ms`)
    }
    if (input.layoutReads > budgets.maxCanvasLayoutReads) {
      failures.push(`${label} canvas layout reads ${input.layoutReads} > ${budgets.maxCanvasLayoutReads}`)
    }
  }
  for (const pan of metrics.pan || []) {
    if (!pan.raf.frameCount || pan.raf.p95IntervalMs === null || pan.raf.p95IntervalMs > budgets.maxRafP95Ms || pan.raf.longFrameCount > budgets.maxLongFrames || pan.raf.maxIntervalMs > budgets.maxFrameMs) {
      failures.push(`pan ${pan.direction} exceeded frame budget: ${JSON.stringify(pan.raf)}`)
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

module.exports = { startFrameMeasurement, stopFrameMeasurement, assertBudgets }
