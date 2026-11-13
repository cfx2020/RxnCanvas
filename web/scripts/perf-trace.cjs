const fs = require("node:fs")
const path = require("node:path")

const traceCategories = [
  "toplevel", "devtools.timeline", "v8", "blink.user_timing", "input", "latencyInfo",
  "cc", "viz", "gpu", "benchmark", "disabled-by-default-devtools.timeline",
]

async function startBrowserTrace(browser, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  const session = await browser.newBrowserCDPSession()
  await session.send("Tracing.start", { categories: traceCategories.join(","), transferMode: "ReturnAsStream" })
  return async () => {
    try {
      const completed = new Promise((resolve) => session.once("Tracing.tracingComplete", resolve))
      await session.send("Tracing.end")
      const { stream } = await completed
      const output = fs.openSync(destination, "w")
      try {
        let eof = false
        while (!eof) {
          const result = await session.send("IO.read", { handle: stream })
          fs.writeSync(output, result.base64Encoded ? Buffer.from(result.data, "base64") : result.data)
          eof = result.eof
        }
      } finally {
        fs.closeSync(output)
        await session.send("IO.close", { handle: stream })
      }
    } finally {
      await session.detach()
    }
  }
}

module.exports = { traceCategories, startBrowserTrace }

function summarizeTrace(events) {
  const open = new Map()
  const spans = []
  const phaseName = /^rxncanvas:(drag-\d+|pan-\d+|zoom|manual)$/
  for (const event of events.slice().sort((a, b) => a.ts - b.ts)) {
    if (!event.cat?.includes("input.scrolling") && event.name !== "EventLatency" && !phaseName.test(event.name)) continue
    const id = event.id2 ?? { local: event.id }
    const identity = JSON.stringify([id.global === undefined ? event.pid : null, id])
    const key = JSON.stringify([event.name, identity])
    if (event.ph === "b") open.set(key, event)
    if (event.ph !== "e" || !open.has(key)) continue
    const begin = open.get(key)
    open.delete(key)
    spans.push({ ...begin, identity, end: event.ts, durationMs: (event.ts - begin.ts) / 1000 })
  }
  const phases = spans.filter((span) => phaseName.test(span.name))
  return phases.map((phase) => {
    const inputs = spans.filter((span) => span.name === "EventLatency" && span.pid === phase.pid
      && span.ts >= phase.ts - 5000 && span.ts < phase.end)
    const incompleteInputs = [...open.values()].filter((event) => event.name === "EventLatency"
      && event.pid === phase.pid && event.ts >= phase.ts - 5000 && event.ts < phase.end).length
    const presented = inputs.filter((span) => span.args?.event_latency?.display_trace_id !== undefined)
    const byType = Object.groupBy(presented, (span) => span.args.event_latency.event_type)
    const mainThread = events.find((event) => event.ph === "M" && event.pid === phase.pid
      && event.name === "thread_name" && event.args?.name === "CrRendererMain")?.tid
    const costs = {}
    for (const name of ["Layout", "UpdateLayoutTree", "Paint"]) {
      const samples = events.filter((event) => event.ph === "X" && event.name === name
        && event.pid === phase.pid && event.tid === mainThread && event.ts >= phase.ts && event.ts < phase.end)
      costs[name] = {
        totalMs: occupiedMs(samples, "ts", "dur"),
        totalThreadMs: samples.length && samples.every((event) => Number.isFinite(event.tts) && Number.isFinite(event.tdur))
          ? occupiedMs(samples, "tts", "tdur") : null,
        ...distribution(samples.map((event) => event.dur / 1000)),
      }
    }
    return {
      phase: phase.name, durationMs: phase.durationMs,
      presentation: {
        trackedInputs: inputs.length, presentedInputs: presented.length,
        inputsWithoutPresentation: inputs.length - presented.length, incompleteInputs,
        byType: Object.fromEntries(Object.entries(byType).map(([type, samples]) => {
          const slowest = samples.reduce((worst, sample) => sample.durationMs > worst.durationMs ? sample : worst)
          return [type, {
            firstMs: samples.sort((a, b) => a.ts - b.ts)[0].durationMs,
            ...distribution(samples.map((sample) => sample.durationMs)),
            slowestStages: spans.filter((span) => span.pid === slowest.pid && span.name !== "EventLatency"
              && span.identity === slowest.identity && span.ts >= slowest.ts && span.end <= slowest.end)
              .map((span) => ({ name: span.name, durationMs: span.durationMs })),
          }]
        })),
      },
      renderer: costs,
    }
  })
}

function occupiedMs(events, startKey, durationKey) {
  let end = -Infinity
  let total = 0
  for (const event of events.slice().sort((a, b) => a[startKey] - b[startKey])) {
    const nextEnd = event[startKey] + event[durationKey]
    total += Math.max(0, nextEnd - Math.max(end, event[startKey]))
    end = Math.max(end, nextEnd)
  }
  return total / 1000
}

function distribution(values) {
  const ordered = values.slice().sort((a, b) => a - b)
  return {
    count: ordered.length,
    p95Ms: ordered.length ? ordered[Math.ceil(ordered.length * 0.95) - 1] : null,
    maxMs: ordered.at(-1) ?? null,
  }
}

if (require.main === module) {
  const input = process.argv[2]
  if (!input) throw new Error("Usage: node scripts/perf-trace.cjs <trace.json>")
  const trace = JSON.parse(fs.readFileSync(input, "utf8"))
  console.log(JSON.stringify(summarizeTrace(trace.traceEvents), null, 2))
}

module.exports.summarizeTrace = summarizeTrace
