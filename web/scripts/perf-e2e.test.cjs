const assert = require("node:assert/strict")
const test = require("node:test")
const vm = require("node:vm")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { connect } = require("../electron/sqlite-driver.cjs")
const { createProjectDocument, interactionOptions, startFrameMeasurement, stopFrameMeasurement, assertBudgets } = require("./perf-e2e.cjs")

function browserFrames() {
  let nextId = 0
  let now = 0
  const callbacks = new Map()
  const listeners = new Map()
  const observers = []
  const surface = {
    addEventListener: (event, callback) => listeners.set(event, callback),
    removeEventListener: (event) => listeners.delete(event),
  }
  const document = { querySelector: () => surface }
  const window = {
    requestAnimationFrame(callback) {
      callbacks.set(++nextId, callback)
      return nextId
    },
    cancelAnimationFrame(id) {
      callbacks.delete(id)
    },
  }
  class PerformanceObserver {
    static supportedEntryTypes = ["longtask", "long-animation-frame"]
    constructor(callback) {
      this.callback = callback
      this.entries = []
      observers.push(this)
    }
    observe({ type }) { this.type = type }
    takeRecords() { return this.entries.splice(0) }
    disconnect() {}
  }
  const context = { window, document, performance: { now: () => now }, PerformanceObserver }
  return {
    window,
    start: () => vm.runInNewContext(`(${startFrameMeasurement})()`, context),
    stop: () => vm.runInNewContext(`(${stopFrameMeasurement})()`, context),
    input: (timestamp = now, type = "pointerdown") => listeners.get(type)?.({ timeStamp: timestamp }),
    observe(type, entries, queued = false) {
      const observer = observers.find((item) => item.type === type)
      if (queued) observer.entries.push(...entries)
      else observer.callback({ getEntries: () => entries })
    },
    tick(timestamp) {
      now = timestamp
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

test("real-workspace SQLite fixture preserves the graph and creates source placeholders", async t => {
  const content = JSON.stringify({
    schemaVersion: 2,
    packageKind: "rxncanvas-project",
    project: { id: "fixture", label: "Fixture" },
    files: [{
      id: "source-1", name: "input.log", kind: "Gaussian", status: "parsed", storedPath: "sources/input.log", size: 42, checksum: "sha256:fixture",
    }],
    canvases: [{ id: "canvas-1", label: "Path", nodes: [], edges: [], barriers: [], viewport: { x: 0, y: 0, zoom: 1 } }],
    activeCanvasId: "canvas-1",
  })

  const archive = await createProjectDocument(content, new Uint8Array())
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-fixture-test-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const target = path.join(root, "fixture.rxncanvas")
  fs.writeFileSync(target, archive.bytes)
  const db = connect(target, { readOnly: true })
  try {
    assert.equal(db.prepare("SELECT label FROM project").get().label, "Fixture")
    assert.equal(db.prepare("SELECT id FROM canvases").get().id, "canvas-1")
    assert.equal(db.prepare("SELECT sz FROM sqlar").get().sz, 0)
    assert.equal(db.prepare("SELECT byte_size FROM sources").get().byte_size, 0)
  } finally { db.close() }
  assert.equal(archive.sourcePayloadBytes, 0)
})

test("measures browser frames independently of sparse or multiple application callbacks", () => {
  const browser = browserFrames()
  const originalRaf = browser.window.requestAnimationFrame
  browser.start()
  browser.input()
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
  browser.input()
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

test("keeps the idle renderer free of sampling callbacks until the first input", () => {
  const browser = browserFrames()
  browser.start()
  assert.equal(browser.pending(), 0)
  browser.tick(300_000)
  assert.equal(browser.pending(), 0)
  browser.input()
  browser.tick(300_016)
  browser.tick(300_032)
  assert.equal(browser.stop().frameCount, 1)
  assert.equal(browser.pending(), 0)
  assert.deepEqual(interactionOptions({ "idle-ms": "300000", "drag-repeats": "5" }), { idleMs: 300000, dragRepeats: 5, selectBeforeIdle: false })
  assert.throws(() => interactionOptions({ "idle-ms": "-1" }), /idle-ms/)
  assert.throws(() => interactionOptions({ "drag-repeats": "1.5" }), /drag-repeats/)
})

test("budgets input-to-first-callback delay even when later frame intervals are short", () => {
  const browser = browserFrames()
  browser.start()
  browser.input(1000, "wheel")
  browser.tick(1500)
  browser.tick(1516)
  const raf = browser.stop()
  assert.equal(raf.firstCallbackMs, 500)
  assert.equal(raf.maxIntervalMs, 16)
  assert.throws(() => assertBudgets(metrics(raf)), /first RAF callback 500/)
})

test("retains long work overlapping the input window and drains pending observer records", () => {
  const browser = browserFrames()
  browser.start()
  browser.observe("longtask", [{ startTime: 900, duration: 20 }, { startTime: 990, duration: 510 }])
  browser.input(1000)
  browser.tick(1500)
  browser.observe("long-animation-frame", [{
    startTime: 995, duration: 510, blockingDuration: 450, scripts: [],
  }], true)
  const raf = browser.stop()
  assert.equal(raf.longTasks.length, 1)
  assert.equal(raf.longTasks[0].startTime, 990)
  assert.equal(raf.longAnimationFrames.length, 1)
  assert.equal(raf.longAnimationFrames[0].startTime, 995)
})

test("rejects delayed first movement and per-frame canvas layout reads", () => {
  const browser = browserFrames()
  browser.start()
  browser.input()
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
  assert.throws(() => assertBudgets({
    ...measured,
    repeatedDrags: [{ raf: measured.raf, input: { firstUpdateMs: 150, layoutReads: 0 } }],
  }), /drag 2 first update 150/)
})
