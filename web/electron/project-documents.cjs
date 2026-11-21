const crypto = require("node:crypto")
const fs = require("node:fs/promises")
const path = require("node:path")
const {
  exportProjectWorkspaceArchive,
  importProjectWorkspaceArchive,
  readProjectContent,
  saveProjectContent,
} = require("./project-store.cjs")

// Workspaces hold disposable editing state; only .rxncanvas files are saved documents.
class ProjectDocuments {
  constructor(root) {
    this.root = path.resolve(root)
    this.sessions = new Map()
    this.pending = new Map()
    this.targets = new Map()
    this.opening = new Map()
    this.disposed = false
  }

  get(projectId) {
    return this.sessions.get(projectId)
  }

  async create(content) {
    if (this.disposed) throw new Error("The project window is closed.")
    const project = JSON.parse(content).project
    if (!project?.id) throw new Error("A project id is required.")
    if (this.sessions.has(project.id)) throw new Error("That project is already open.")
    await fs.mkdir(this.root, { recursive: true })
    const projectDirectory = await fs.mkdtemp(path.join(this.root, "project-"))
    try {
      const saved = await saveProjectContent(projectDirectory, content)
      if (this.disposed) throw new Error("The project window is closed.")
      const session = { projectDirectory, filePath: null, archive: {} }
      this.sessions.set(project.id, session)
      return { ...saved, filePath: null }
    } catch (error) {
      await fs.rm(projectDirectory, { recursive: true, force: true })
      throw error
    }
  }

  async open(filePath) {
    if (this.disposed) throw new Error("The project window is closed.")
    const documentPath = path.resolve(filePath)
    const key = documentPathKey(documentPath)
    if (this.opening.has(key)) return { ...await this.opening.get(key), alreadyOpen: true }
    for (const session of this.sessions.values()) {
      if (documentPathKey(session.filePath) === key) {
        if (session.closing) throw new Error("That project is closing.")
        return { projectDirectory: session.projectDirectory, filePath: session.filePath, content: await readProjectContent(session.projectDirectory), alreadyOpen: true }
      }
    }
    const opening = this.openDocument(documentPath)
    this.opening.set(key, opening)
    try { return await opening }
    finally { this.opening.delete(key) }
  }

  async openDocument(documentPath) {
    await fs.mkdir(this.root, { recursive: true })
    const projectDirectory = path.join(this.root, `project-${crypto.randomUUID()}`)
    try {
      const archive = {}
      await importProjectWorkspaceArchive(documentPath, projectDirectory, { archive })
      let content = await readProjectContent(projectDirectory)
      const value = JSON.parse(content)
      if (value?.packageKind !== "rxncanvas-project" || !value.project?.id) throw new Error("Invalid RxnCanvas project.")
      for (const file of value.files ?? []) {
        const relative = file.storedPath
        if (typeof relative !== "string" || !relative.startsWith("sources/") || relative.includes("\\")
          || relative.split("/").some((part) => part === ".." || part === ".")) {
          throw new Error(`The original file ${file.name} is missing from the project.`)
        }
        if (!(await fs.stat(path.join(projectDirectory, relative))).isFile()) throw new Error(`The original file ${file.name} is missing from the project.`)
        delete file.sourcePath
      }
      if (this.sessions.has(value.project.id)) {
        value.project.id = `project-${crypto.randomUUID()}`
      }
      content = JSON.stringify(value)
      await saveProjectContent(projectDirectory, content)
      if (this.disposed) throw new Error("The project window is closed.")
      this.sessions.set(value.project.id, { projectDirectory, filePath: documentPath, archive })
      return { content, projectDirectory, filePath: documentPath }
    } catch (error) {
      await fs.rm(projectDirectory, { recursive: true, force: true })
      throw error
    }
  }

  async save(content, targetPath) {
    const projectId = JSON.parse(content).project?.id
    const session = this.sessions.get(projectId)
    if (this.disposed || !session || session.closing) throw new Error("The project is no longer open.")
    const previous = this.pending.get(projectId) ?? Promise.resolve()
    const saving = previous.catch(() => {}).then(async () => {
      if (session.closing || this.disposed) throw new Error("The project is no longer open.")
      const filePath = targetPath ? projectDocumentPath(targetPath) : session.filePath
      if (!filePath) return { canceled: true, needsSaveAs: true }
      const owner = [...this.sessions.entries()].find(([id, other]) => (
        id !== projectId && documentPathKey(other.filePath) === documentPathKey(filePath)
      ))
      const key = documentPathKey(filePath)
      if (owner || (this.targets.has(key) && this.targets.get(key) !== projectId)) {
        throw new Error("That file is open as another project. Choose a different file.")
      }
      const project = JSON.parse(content)
      for (const file of project.files ?? []) {
        if (file.parse?.warnings?.some((warning) => ["parse_deferred", "parse_queued", "parse_running"].includes(warning.code))) {
          throw new Error(`Wait for ${file.name} to finish importing before saving.`)
        }
        if (!file.storedPath && !file.sourcePath) {
          throw new Error(`The original file ${file.name} is unavailable. Reimport it before saving.`)
        }
      }
      this.targets.set(key, projectId)
      try {
        await exportProjectWorkspaceArchive(session.projectDirectory, filePath, { content, requireSources: true, archive: session.archive })
        const savedContent = await readProjectContent(session.projectDirectory)
        session.filePath = filePath
        return { canceled: false, filePath, projectDirectory: session.projectDirectory, content: savedContent }
      } finally { this.targets.delete(key) }
    })
    this.pending.set(projectId, saving)
    try {
      return await saving
    } finally {
      if (this.pending.get(projectId) === saving) this.pending.delete(projectId)
    }
  }

  async forget(projectId) {
    const session = this.sessions.get(projectId)
    if (!session) return
    session.closing = true
    await this.pending.get(projectId)?.catch(() => {})
    try {
      await fs.rm(session.projectDirectory, { recursive: true, force: true })
      this.sessions.delete(projectId)
    } catch (error) {
      session.closing = false
      throw error
    }
  }

  async dispose() {
    this.disposed = true
    await Promise.allSettled([...this.opening.values(), ...this.pending.values()])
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
