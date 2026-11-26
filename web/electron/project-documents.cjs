const crypto = require("node:crypto")
const fs = require("node:fs/promises")
const path = require("node:path")
const { ProjectDatabaseClient } = require("./project-database-client.cjs")
const { fileVersion } = require("./project-publication.cjs")
const { localWorkspace } = require("./local-workspace.cjs")

class ProjectDocuments {
  constructor(root) {
    this.root = localWorkspace(root)
    this.sessions = new Map()
    this.pending = new Map()
    this.targets = new Map()
    this.opening = new Map()
    this.client = new ProjectDatabaseClient()
    this.disposed = false
  }

  get(id) { return this.sessions.get(id) }

  async create(id, changes) {
    if (this.disposed) throw new Error("The project window is closed.")
    if (typeof id !== "string" || !id || this.sessions.has(id) || this.pending.has(id)) throw new Error("Invalid or duplicate project id.")
    const directory = path.join(this.root, `project-${crypto.randomUUID()}`)
    const creating = this.client.request("create", { id, directory, changes })
    this.pending.set(id, creating)
    try {
      const created = await creating
      if (this.disposed) throw new Error("The project window is closed.")
      this.sessions.set(id, { projectDirectory: directory, filePath: null, version: null, revision: created.revision })
      return { projectId: id, ...created, projectDirectory: directory, filePath: null }
    } catch (error) {
      await this.client.request("close", { id }).catch(() => {})
      await fs.rm(directory, { recursive: true, force: true })
      throw error
    } finally { this.pending.delete(id) }
  }

  async open(filePath) {
    if (this.disposed) throw new Error("The project window is closed.")
    const documentPath = path.resolve(filePath)
    const key = documentPathKey(documentPath)
    if (this.opening.has(key)) return { ...await this.opening.get(key), alreadyOpen: true }
    for (const [id, session] of this.sessions) {
      if (documentPathKey(session.filePath) === key) {
        if (session.closing) throw new Error("That project is closing.")
        return { projectId: id, projectDirectory: session.projectDirectory, filePath: session.filePath, alreadyOpen: true }
      }
    }
    const opening = this.openDocument(documentPath)
    this.opening.set(key, opening)
    try { return await opening } finally { this.opening.delete(key) }
  }

  async openDocument(filePath) {
    const id = `project-${crypto.randomUUID()}`
    const directory = path.join(this.root, `project-${crypto.randomUUID()}`)
    try {
      const opened = await this.client.request("open", { id, directory, filePath })
      if (this.disposed) throw new Error("The project window is closed.")
      this.sessions.set(id, { projectDirectory: directory, filePath, version: opened.version, revision: 0 })
      return { projectId: id, projectDirectory: directory, filePath, overview: opened.overview, revision: 0 }
    } catch (error) {
      await this.client.request("close", { id }).catch(() => {})
      await fs.rm(directory, { recursive: true, force: true })
      throw error
    }
  }

  request(id, operation, args = {}) {
    const session = this.sessions.get(id)
    if (this.disposed || !session || session.closing) throw new Error("The project is no longer open.")
    return this.client.request(operation, { ...args, id })
  }

  async save(id, changes, revision, targetPath, confirmedVersion) {
    const session = this.sessions.get(id)
    if (this.disposed || !session || session.closing) throw new Error("The project is no longer open.")
    const previous = this.pending.get(id) ?? Promise.resolve()
    const saving = previous.catch(() => {}).then(async () => {
      if (session.closing || this.disposed) throw new Error("The project is no longer open.")
      const filePath = targetPath ? projectDocumentPath(targetPath) : session.filePath
      if (!filePath) return { canceled: true, needsSaveAs: true }
      const key = documentPathKey(filePath)
      const owner = [...this.sessions].find(([otherId, other]) => otherId !== id && documentPathKey(other.filePath) === key)
      if (owner || (this.targets.has(key) && this.targets.get(key) !== id)) throw new Error("That file is open as another project. Choose a different file.")
      this.targets.set(key, id)
      try {
        const expected = confirmedVersion !== undefined ? confirmedVersion
          : documentPathKey(session.filePath) === key ? session.version : await fileVersion(filePath, { missing: true })
        const saved = await this.client.request("save", { id, changes, revision, target: filePath, expected })
        session.revision = saved.revision
        if (!saved.error) { session.filePath = filePath; session.version = saved.version }
        return { ...saved, canceled: false, filePath: session.filePath, projectDirectory: session.projectDirectory }
      } finally { this.targets.delete(key) }
    })
    this.pending.set(id, saving)
    try { return await saving } finally { if (this.pending.get(id) === saving) this.pending.delete(id) }
  }

  async forget(id) {
    const session = this.sessions.get(id)
    if (!session) return
    session.closing = true
    await this.pending.get(id)?.catch(() => {})
    await this.client.request("close", { id })
    this.sessions.delete(id)
    // Cache cleanup cannot resurrect a document whose worker is already closed.
    await fs.rm(session.projectDirectory, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }

  async dispose() {
    this.disposed = true
    await Promise.allSettled([...this.opening.values(), ...this.pending.values()])
    await this.client.dispose()
    this.sessions.clear()
    await fs.rm(this.root, { recursive: true, force: true })
  }
}

function projectDocumentPath(filePath) {
  const resolved = path.resolve(filePath)
  return resolved.toLowerCase().endsWith(".rxncanvas") ? resolved : `${resolved}.rxncanvas`
}

function documentPathKey(filePath) {
  if (!filePath) return null
  const resolved = path.resolve(filePath)
  return process.platform === "win32" || process.platform === "darwin" ? resolved.toLowerCase() : resolved
}

module.exports = { ProjectDocuments, projectDocumentPath }
