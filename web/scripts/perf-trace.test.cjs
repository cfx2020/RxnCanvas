const assert = require("node:assert/strict")
const test = require("node:test")
const { summarizeTrace } = require("./perf-trace.cjs")

test("reports only input samples with presentation feedback and keeps processes and reused trace IDs separate", () => {
  const span = (name, id, start, end, args = {}, pid = 1) => [
    { name, cat: "input.scrolling", id2: { local: id }, pid, ts: start, ph: "b", args },
    { name, cat: "input.scrolling", id2: { local: id }, pid, ts: end, ph: "e" },
  ]
  const trace = [
    ...span("rxncanvas:drag-1", "phase", 10_000, 100_000),
    ...span("EventLatency", "input", 11_000, 31_000, { event_latency: { event_type: "MOUSE_DRAGGED", display_trace_id: 1 } }),
    ...span("RendererMainProcessing", "input", 12_000, 20_000),
    ...span("EventLatency", "input", 40_000, 41_000, { event_latency: { event_type: "MOUSE_DRAGGED" } }),
    ...span("EventLatency", "input", 45_000, 95_000, { event_latency: { event_type: "MOUSE_DRAGGED", display_trace_id: 2 } }, 2),
    { name: "thread_name", ph: "M", pid: 1, tid: 3, args: { name: "CrRendererMain" } },
    { name: "Layout", ph: "X", pid: 1, tid: 3, ts: 20_000, dur: 2000 },
    { name: "Layout", ph: "X", pid: 2, tid: 3, ts: 20_000, dur: 4000 },
    { name: "EventLatency", id2: { local: "unfinished" }, pid: 1, ts: 80_000, ph: "b" },
  ]
  const [result] = summarizeTrace(trace.reverse())
  assert.equal(result.presentation.trackedInputs, 2)
  assert.equal(result.presentation.presentedInputs, 1)
  assert.equal(result.presentation.inputsWithoutPresentation, 1)
  assert.equal(result.presentation.incompleteInputs, 1)
  assert.deepEqual(result.presentation.byType.MOUSE_DRAGGED, {
    firstMs: 20, count: 1, p95Ms: 20, maxMs: 20,
    slowestStages: [{ name: "RendererMainProcessing", durationMs: 8 }],
  })
  assert.equal(result.renderer.Layout.totalMs, 2)
  assert.equal(result.renderer.Layout.totalThreadMs, null)
})

test("keeps nested paint spans from inflating totals and separates wall time from thread time", () => {
  const [result] = summarizeTrace([
    { name: "thread_name", ph: "M", pid: 1, tid: 3, args: { name: "CrRendererMain" } },
    { name: "rxncanvas:manual", id2: { local: "phase" }, pid: 1, ts: 10_000, ph: "b" },
    { name: "rxncanvas:manual", id2: { local: "phase" }, pid: 1, ts: 100_000, ph: "e" },
    { name: "Paint", ph: "X", pid: 1, tid: 3, ts: 20_000, dur: 10_000, tts: 1000, tdur: 3000 },
    { name: "Paint", ph: "X", pid: 1, tid: 3, ts: 22_000, dur: 4000, tts: 1500, tdur: 1000 },
    { name: "Paint", ph: "X", pid: 1, tid: 3, ts: 40_000, dur: 2000, tts: 6000, tdur: 1000 },
  ])
  assert.equal(result.renderer.Paint.totalMs, 12)
  assert.equal(result.renderer.Paint.totalThreadMs, 4)
  assert.equal(result.renderer.Paint.count, 3)
  assert.equal(result.presentation.presentedInputs, 0)
})

test("matches raw async IDs without attributing unrelated stages to an input", () => {
  const span = (name, id, start, end, args = {}) => [
    { name, cat: "input.scrolling", id, pid: 1, ts: start, ph: "b", args },
    { name, cat: "input.scrolling", id, pid: 1, ts: end, ph: "e" },
  ]
  const [result] = summarizeTrace([
    ...span("rxncanvas:drag-1", "phase", 10_000, 100_000),
    ...span("EventLatency", "input", 11_000, 50_000, { event_latency: { event_type: "MOUSE_DRAGGED", display_trace_id: 1 } }),
    ...span("RendererMainProcessing", "input", 12_000, 20_000),
    ...span("RendererMainProcessing", "unrelated", 21_000, 31_000),
  ])
  assert.deepEqual(result.presentation.byType.MOUSE_DRAGGED.slowestStages, [
    { name: "RendererMainProcessing", durationMs: 8 },
  ])
})
