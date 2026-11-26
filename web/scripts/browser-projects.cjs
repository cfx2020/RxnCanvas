const crypto = require("node:crypto")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { Transform } = require("node:stream")
const { pipeline } = require("node:stream/promises")
const { ProjectDocuments } = require("../electron/project-documents.cjs")
const { localWorkspace } = require("../electron/local-workspace.cjs")
const { assertLocalRequest } = require("./browser-engine.cjs")

const maxBytes = 512 * 1024 * 1024

function createBrowserProjectMiddleware() {
  const localRoot = process.platform === "darwin" ? path.join(os.homedir(), "Library", "Caches")
    : process.platform === "win32" ? process.env.LOCALAPPDATA : path.join(os.homedir(), ".cache")
  if (!localRoot) throw new Error("A local application cache directory is required.")
  const root = localWorkspace(path.join(localRoot, "RxnCanvas", `browser-${process.pid}-${crypto.randomUUID()}`))
  const documents = new ProjectDocuments(path.join(root, "sessions"))
  let activeUploads = 0
  const middleware = (request, response, next) => {
    const url = new URL(request.url, "http://127.0.0.1")
    if (!url.pathname.startsWith("/api/project/")) return next()
    void handle(request, response, url).catch(error => {
      if (response.headersSent) return response.destroy(error)
      send(response, error.status || 400, { ok: false, error: { code: error.code, message: error.message } })
    })
  }
  middleware.dispose = async () => { await documents.dispose(); await fs.promises.rm(root, { recursive: true, force: true }) }
  return middleware

  async function handle(request, response, url) {
    assertLocalRequest(request)
    const operation = url.pathname.slice("/api/project/".length)
    if (operation === "download") {
      if (request.method !== "GET") throw new Error("Expected GET.")
      const session = documents.get(url.searchParams.get("projectId"))
      if (!session?.filePath) throw new Error("No saved document is available.")
      const stats = await fs.promises.stat(session.filePath)
      if (stats.size > maxBytes) throw new Error("Browser projects are limited to 512 MiB.")
      response.writeHead(200, { "content-type": "application/vnd.sqlite3", "content-length": stats.size, "cache-control": "no-store" })
      await pipeline(fs.createReadStream(session.filePath), response)
      return
    }
    if (request.method !== "POST") throw new Error("Expected POST.")
    if (operation === "open" || operation === "source") {
      if (activeUploads >= 3) throw new Error("Project uploads are busy. Retry shortly.")
      if (request.headers["content-type"] !== "application/octet-stream") throw new Error("Expected complete file bytes.")
      activeUploads++
      const temporary = path.join(root, `upload-${crypto.randomUUID()}`)
      try {
        await fs.promises.mkdir(root, { recursive: true })
        let size = 0
        request.setTimeout(120000, () => request.destroy(new Error("Project upload timed out.")))
        await pipeline(request, new Transform({ transform(chunk, _encoding, callback) {
          size += chunk.length
          callback(size > maxBytes ? new Error("Browser files are limited to 512 MiB.") : null, chunk)
        } }), fs.createWriteStream(temporary, { flags: "wx", mode: 0o600 }))
        const data = operation === "open" ? await documents.open(temporary)
          : await documents.request(url.searchParams.get("projectId"), "stageBytes", { filePath: temporary })
        if (operation === "open") { documents.get(data.projectId).filePath = null; documents.get(data.projectId).version = null; data.filePath = null }
        send(response, 200, { ok: true, data })
      } finally {
        activeUploads--
        await fs.promises.rm(temporary, { force: true })
      }
      return
    }
    if (request.headers["content-type"] !== "application/json") throw new Error("Expected JSON.")
    let length = 0
    const chunks = []
    for await (const chunk of request) {
      length += chunk.length
      if (length > 64 * 1024 * 1024) throw new Error("Project request exceeds 64 MiB.")
      chunks.push(chunk)
    }
    const payload = JSON.parse(Buffer.concat(chunks))
    let data
    if (operation === "create") data = await documents.create(payload.projectId, changes(payload.changes))
    else if (operation === "save") {
      const session = documents.get(payload.projectId)
      if (!session) throw new Error("The project is no longer open.")
      data = await documents.save(payload.projectId, changes(payload.changes), payload.revision, path.join(session.projectDirectory, "download.rxncanvas"))
    } else if (operation === "close") {
      await documents.forget(payload.projectId)
      data = {}
    } else if (operation === "request" && ["details", "image", "stageRows", "audit"].includes(payload.operation)) {
      data = await documents.request(payload.projectId, payload.operation, payload.args)
      if (payload.operation === "image") data = Array.from(data)
    } else throw new Error("Unknown project request.")
    send(response, 200, { ok: true, data })
  }
}

function changes(value) {
  return { ...value, images: (value.images ?? []).map(image => ({ ...image, bytes: new Uint8Array(image.bytes) })) }
}

function send(response, status, data) {
  if (response.destroyed || response.writableEnded) return
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
  response.end(JSON.stringify(data))
}

module.exports = { createBrowserProjectMiddleware }
