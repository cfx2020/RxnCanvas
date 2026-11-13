const fs = require("node:fs")
const { performance } = require("node:perf_hooks")

const destination = process.env.RXNCANVAS_PERF_STARTUP_FILE

function recordPerformanceEvent(event, details) {
  if (!destination) return
  fs.appendFileSync(destination, `${JSON.stringify({
    event, atEpochMs: performance.timeOrigin + performance.now(), pid: process.pid, ...details,
  })}\n`)
}

module.exports = { recordPerformanceEvent }
