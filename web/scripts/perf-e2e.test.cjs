const assert = require("node:assert/strict")
const test = require("node:test")
const vm = require("node:vm")
const { strFromU8, unzipSync } = require("fflate")
const { createProjectArchive, startFrameMeasurement, stopFrameMeasurement, assertBudgets } = require("./perf-e2e.cjs")

function browserFrames() {
  let nextId = 0
  const callbacks = new Map()
  const window = {
    requestAnimationFrame(callback) {
      callbacks.set(++nextId, callback)
      return nextId
    },
    cancelAnimationFrame(id) {
      callbacks.delete(id)
    },
  }
  return {
    window,
    start: () => vm.runInNewContext(`(${startFrameMeasurement})()`, { window }),
    stop: () => vm.runInNewContext(`(${stopFrameMeasurement})()`, { window }),
    tick(timestamp) {
      const frame = [...callbacks.values()]
      callbacks.clear()
      for (const callback of frame) callback(timestamp)
    },
    pending: () => callbacks.size,
  }
}

function metrics(raf) {
  return { raf, sidebar: { layoutCount: 1, recalcStyleCount: 1 }, consoleErrors: [] }
}

test("real-workspace archive fixture preserves project state and creates source placeholders", () => {
  const content = JSON.stringify({
    schemaVersion: 2,
    packageKind: "rxncanvas-project",
    project: { id: "fixture", label: "Fixture" },
    files: [{
      id: "source-1", name: "input.log", storedPath: "sources/input.log", size: 42, checksum: "sha256:fixture",
    }],
    canvases: [{ id: "canvas-1", nodes: [], edges: [], barriers: [] }],
    activeCanvasId: "canvas-1",
  })

  const archive = createProjectArchive(content, new Uint8Array())
  const entries = unzipSync(archive.bytes)
  assert.equal(strFromU8(entries[".rxncanvas/project.json"]), content)
  assert.equal(strFromU8(entries[".rxncanvas/manifest.json"]).includes("sha256:fixture"), true)
  assert.equal(strFromU8(entries["sources/input.log"]), "")
  assert.equal(archive.sourcePayloadBytes, 0)
})

test("measures browser frames independently of sparse or multiple application callbacks", () => {
  const browser = browserFrames()
  const originalRaf = browser.window.requestAnimationFrame
  browser.start()
  for (let frame = 0; frame <= 80; frame++) {
    if (frame % 5 === 0) {
      browser.window.requestAnimationFrame(() => {})
      browser.window.requestAnimationFrame(() => {})
    }
    browser.tick(frame * 16)
  }
  const raf = browser.stop()
  assert.equal(browser.window.requestAnimationFrame, originalRaf)
  assert.equal(raf.frameCount, 80)
  assert.equal(raf.minIntervalMs, 16)
  assert.equal(raf.p95IntervalMs, 16)
  assert.equal(raf.longFrameCount, 0)
  assert.doesNotThrow(() => assertBudgets(metrics(raf)))
  assert.equal(browser.pending(), 0)
})

test("rejects real long frames even when the p95 remains within budget", () => {
  const browser = browserFrames()
  browser.start()
  let timestamp = 0
  browser.tick(timestamp)
  for (let frame = 1; frame <= 80; frame++) {
    timestamp += frame % 20 === 0 && frame < 80 ? 96 : 16
    browser.tick(timestamp)
  }
  const raf = browser.stop()
  assert.equal(raf.p95IntervalMs, 16)
  assert.equal(raf.longFrameCount, 3)
  assert.throws(() => assertBudgets(metrics(raf)), /long frames 3 > 2/)
})

test("rejects an empty measurement and cancels its pending frame", () => {
  const browser = browserFrames()
  browser.start()
  const raf = browser.stop()
  assert.throws(() => assertBudgets(metrics(raf)), /captured no frames/)
  assert.equal(browser.pending(), 0)
})

test("rejects delayed first movement and per-frame canvas layout reads", () => {
  const browser = browserFrames()
  browser.start()
  for (let frame = 0; frame <= 80; frame++) browser.tick(frame * 16)
  const measured = metrics(browser.stop())
  assert.throws(() => assertBudgets({
    ...measured, dragInput: { firstUpdateMs: null, layoutReads: 1 },
  }), /drag first update missing/)
  assert.throws(() => assertBudgets({
    ...measured, dragInput: { firstUpdateMs: 5, layoutReads: 80 },
  }), /drag canvas layout reads 80/)
  assert.throws(() => assertBudgets({
    ...measured,
    pan: [{ direction: 1, raf: measured.raf, input: { firstUpdateMs: 150, layoutReads: 0 } }],
  }), /pan 1 first update 150/)
  assert.throws(() => assertBudgets({
    ...measured,
    workspaceOpen: { readyAfterTwoFramesMs: 2500 },
  }), /renderer open 2500/)
  assert.throws(() => assertBudgets({
    ...measured,
    zoom: { wheelEvents: 40, raf: measured.raf, input: { firstUpdateMs: 150, layoutReads: 40 } },
  }), /zoom first update 150/)
})
