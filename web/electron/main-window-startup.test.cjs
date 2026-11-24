const assert = require("node:assert/strict")
const crypto = require("node:crypto")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const test = require("node:test")
const { ProjectDocuments } = require("./project-documents.cjs")
const { materializeImportSourceFile } = require("./project-store.cjs")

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

test("editing workspaces survive OS temp cleanup under the default or overridden user data directory", async (t) => {
  const initialization = mainSource.match(/function createMainWindow\(\) \{([\s\S]*?)\n  const window = new BrowserWindow/)?.[1]
  const userDataBody = mainSource.match(/function userDataDirectory\(\) \{([\s\S]*?)\n\}/)?.[1]
  assert.ok(initialization, "document workspace initialization missing")
  assert.ok(userDataBody, "user data directory helper missing")
  const createDocuments = new Function("ProjectDocuments", "path", "app", "process", "crypto", "userDataDirectoryOverride", `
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
      const documents = createDocuments(ProjectDocuments, path, app, process, crypto, overriddenUserData)
      const reopenedDocuments = createDocuments(ProjectDocuments, path, app, process, crypto, overriddenUserData)
      assert.notEqual(documents.root, reopenedDocuments.root)
      const snapshot = {
        schemaVersion: 2, packageKind: "rxncanvas-project",
        project: { id: "study", label: "Study" }, files: [],
        canvases: [{ id: "path", label: "Path", nodes: [], edges: [], barriers: [] }],
      }
      const session = await documents.create(JSON.stringify(snapshot))
      fs.mkdirSync(temporary, { recursive: true })
      const raw = Buffer.from([0, 255, 10, 13, 97, 98, 99])
      const originalPath = path.join(temporary, "original.log")
      fs.writeFileSync(originalPath, raw)
      const source = await materializeImportSourceFile(session.projectDirectory, { id: "source", name: "original.log", sourcePath: originalPath }, 0)
      snapshot.files = [{ ...source, kind: "Gaussian", status: "parsed", parse: { parsed: true } }]
      await documents.save(JSON.stringify(snapshot), path.join(root, "Study.rxncanvas"))

      fs.rmSync(temporary, { recursive: true, force: true })
      assert.deepEqual(fs.readFileSync(path.join(session.projectDirectory, source.storedPath)), raw)
      assert.equal(path.dirname(documents.root), path.join(overriddenUserData ?? userData, "document-workspaces"))
      snapshot.canvases[0].label = "Edited after cleanup"
      const saved = await documents.save(JSON.stringify(snapshot))
      const opened = await reopenedDocuments.open(saved.filePath)
      const project = JSON.parse(opened.content)
      assert.equal(project.canvases[0].label, "Edited after cleanup")
      assert.deepEqual(fs.readFileSync(path.join(opened.projectDirectory, project.files[0].storedPath)), raw)
      await documents.dispose()
      assert.equal(fs.existsSync(documents.root), false)
      assert.equal(fs.existsSync(opened.projectDirectory), true)
      await reopenedDocuments.dispose()
      assert.equal(fs.existsSync(reopenedDocuments.root), false)
    })
  }
})
