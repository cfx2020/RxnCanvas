const { parentPort } = require("node:worker_threads")
const fs = require("node:fs/promises")
const path = require("node:path")
const { ProjectDatabase, validateSnapshot } = require("./project-database.cjs")
const { copyDocument, publishDatabase } = require("./project-publication.cjs")

const sessions = new Map()
const operations = {
  async create({ id, directory, changes }) {
    await fs.mkdir(directory, { recursive: true })
    const database = new ProjectDatabase(directory)
    try {
      database.apply(changes)
      sessions.set(id, { database, revision: 0 })
      return { overview: database.overview(), revision: 0 }
    } catch (error) { database.close(); throw error }
  },
  async open({ id, directory, filePath }) {
    await fs.mkdir(directory, { recursive: true })
    const version = await copyDocument(filePath, path.join(directory, "working.sqlite"))
    const database = new ProjectDatabase(directory, { existing: true })
    sessions.set(id, { database, revision: 0 })
    return { overview: database.overview(), version, revision: 0 }
  },
  async overview({ id }) { return requireSession(id).database.overview() },
  async stageBytes({ id, filePath, identity }) { return requireSession(id).database.stageBytes(filePath, identity) },
  async stageRows({ id, token, rows }) { return requireSession(id).database.stageRows(token, rows) },
  async details({ id, sources, parts }) { return requireSession(id).database.details(sources, parts) },
  async image({ id, name }) { return requireSession(id).database.readImage(name) },
  async audit({ id }) {
    const session = requireSession(id)
    session.audit ??= { names: session.database.db.prepare("SELECT name FROM sqlar ORDER BY name").all().map(row => row.name), cursor: 0, issues: [] }
    const audit = session.audit
    if (audit.cursor < audit.names.length) {
      const name = audit.names[audit.cursor++]
      try { await session.database.auditEntry(name) }
      catch (error) { audit.issues.push({ severity: "error", code: "embedded_file_damaged", message: `${name}: ${error.message}` }) }
    }
    return { done: audit.cursor >= audit.names.length, issues: audit.issues }
  },
  async materialize({ id, sourceId, sha256 }) { return requireSession(id).database.materialize(sourceId, sha256) },
  async save({ id, revision, changes, target, expected }) {
    const session = requireSession(id)
    if (session.revision !== revision) throw new Error("The local save state changed. Reopen the project before saving.")
    session.database.apply(changes)
    session.revision += 1
    try {
      const version = await publishDatabase(session.database.db, target, expected, validateSnapshot)
      return { applied: true, revision: session.revision, version }
    } catch (error) {
      return { applied: true, revision: session.revision, error: { code: error.code || "project_save_failed", message: error.message } }
    }
  },
  async close({ id }) {
    const session = sessions.get(id)
    if (session) { session.database.close(); sessions.delete(id) }
  },
}
function requireSession(id) {
  const session = sessions.get(id)
  if (!session) throw new Error("The project is no longer open.")
  return session
}
let tail = Promise.resolve()
parentPort.on("message", ({ requestId, operation, args }) => {
  const running = tail.then(async () => {
    if (!Object.hasOwn(operations, operation)) throw new Error("Unknown project operation.")
    return operations[operation](args)
  })
  tail = running.catch(() => {})
  running.then(
    result => parentPort.postMessage({ requestId, result }),
    error => parentPort.postMessage({ requestId, error: { code: error.code, message: error.message } }),
  )
})
