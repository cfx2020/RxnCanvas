const path = require("node:path")
const { Worker } = require("node:worker_threads")

class ProjectDatabaseClient {
  constructor() {
    this.nextId = 0
    this.pending = new Map()
    this.worker = new Worker(path.join(__dirname, "project-database-worker.cjs"))
    this.worker.unref()
    this.worker.on("message", ({ requestId, result, error }) => {
      const request = this.pending.get(requestId)
      if (!request) return
      this.pending.delete(requestId)
      if (!this.pending.size) this.worker.unref()
      if (error) request.reject(Object.assign(new Error(error.message), { code: error.code }))
      else request.resolve(result)
    })
    this.worker.on("error", error => this.fail(error))
    this.worker.on("exit", () => this.fail(new Error("The project storage worker stopped. Current edits are still in this window.")))
  }
  fail(error) {
    this.failure = error
    for (const request of this.pending.values()) request.reject(error)
    this.pending.clear()
  }
  request(operation, args) {
    if (this.failure) return Promise.reject(this.failure)
    const requestId = ++this.nextId
    return new Promise((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject })
      this.worker.ref()
      this.worker.postMessage({ requestId, operation, args })
    })
  }
  async dispose() { await this.worker.terminate() }
}
module.exports = { ProjectDatabaseClient }
