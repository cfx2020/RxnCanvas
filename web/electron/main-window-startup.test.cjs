const assert = require("node:assert/strict")
const crypto = require("node:crypto")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const test = require("node:test")
const { ProjectDocuments } = require("./project-documents.cjs")
const { project, initialChanges, stageSource } = require("./test-fixtures/project.cjs")
const { graphRows, diffRows } = require("../shared/project-rows.mjs")

const mainSource = fs.readFileSync(path.join(__dirname, "main.cjs"), "utf8")

test("main window is maximized before it is first shown", () => {
  const body = mainSource.match(/window\.once\("ready-to-show", \(\) => \{([\s\S]*?)\n  \}\)/)?.[1]
  assert.ok(body, "ready-to-show handler missing")

  const events = []
  let ready
  new Function("window", `window.once("ready-to-show", () => {${body}\n})`)({
    once: (event, callback) => {
      assert.equal(event, "ready-to-show")
      ready = callback
    },
    maximize: () => events.push("maximize"),
    show: () => events.push("show"),
  })

  ready()
  assert.deepEqual(events, ["maximize", "show"])
  assert.doesNotMatch(body, /setFullScreen/)
})

test("editing workspaces use local app data and survive OS temp cleanup", async (t) => {
  const initialization = mainSource.match(/function createMainWindow\(\) \{([\s\S]*?)\n  const window = new BrowserWindow/)?.[1]
  const userDataBody = mainSource.match(/function userDataDirectory\(\) \{([\s\S]*?)\n\}/)?.[1]
  assert.ok(initialization, "document workspace initialization missing")
  assert.ok(userDataBody, "user data directory helper missing")
  const createDocuments = new Function("ProjectDocuments", "path", "app", "process", "crypto", "userDataDirectoryOverride", "os", `
    let projectDocuments
    function userDataDirectory() {${userDataBody}\n}
    ${initialization}
    return projectDocuments
  `)

  for (const override of [false, true]) {
    await t.test(override ? "isolated user data override" : "default application data", async (t) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-workspace-root-"))
      t.after(() => fs.rmSync(root, { recursive: true, force: true }))
      const temporary = path.join(root, "os-temp")
      const userData = path.join(root, "app-data")
      const overriddenUserData = override ? path.join(root, "isolated-app-data") : undefined
      const app = { getPath: (name) => {
        assert.ok(name === "userData" || name === "temp")
        return name === "temp" ? temporary : userData
      } }
      const runtime = { platform: "darwin", pid: process.pid, env: {} }
      const home = { homedir: () => root }
      const documents = createDocuments(ProjectDocuments, path, app, runtime, crypto, overriddenUserData, home)
      const reopenedDocuments = createDocuments(ProjectDocuments, path, app, runtime, crypto, overriddenUserData, home)
      t.after(async () => { await documents.dispose(); await reopenedDocuments.dispose() })
      assert.notEqual(documents.root, reopenedDocuments.root)
      const snapshot = project()
      const rows = graphRows(snapshot)
      await documents.create("study", initialChanges(snapshot))
      fs.mkdirSync(temporary, { recursive: true })
      const raw = Buffer.from([0, 255, 10, 13, 97, 98, 99])
      const originalPath = path.join(temporary, "original.log")
      fs.writeFileSync(originalPath, raw)
      const source = await stageSource(documents, "study", originalPath)
      const sources = [{ id: source.id, sha256: source.checksum.slice(7), position: 0 }]
      await documents.save("study", { tables: {}, sources, images: [] }, 0, path.join(root, "Study.rxncanvas"))

      fs.rmSync(temporary, { recursive: true, force: true })
      const original = await documents.request("study", "materialize", { sourceId: source.id, sha256: source.checksum.slice(7) })
      assert.deepEqual(fs.readFileSync(original.filePath), raw)
      assert.equal(path.dirname(documents.root), fs.realpathSync(path.join(overriddenUserData ?? path.join(root, "Library", "Application Support"), "RxnCanvas", "document-workspaces")))
      snapshot.canvases[0].label = "Edited after cleanup"
      const saved = await documents.save("study", { tables: diffRows(rows, graphRows(snapshot, rows)), sources, images: [] }, 1)
      const opened = await reopenedDocuments.open(saved.filePath)
      assert.equal(opened.overview.canvases[0].label, "Edited after cleanup")
      const extracted = await reopenedDocuments.request(opened.projectId, "materialize", { sourceId: source.id, sha256: source.checksum.slice(7) })
      assert.deepEqual(fs.readFileSync(extracted.filePath), raw)
      await documents.dispose()
      assert.equal(fs.existsSync(documents.root), false)
      assert.equal(fs.existsSync(opened.projectDirectory), true)
      await reopenedDocuments.dispose()
      assert.equal(fs.existsSync(reopenedDocuments.root), false)
    })
  }
})
