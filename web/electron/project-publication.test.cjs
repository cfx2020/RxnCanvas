const assert = require("node:assert/strict")
const fs = require("node:fs/promises")
const path = require("node:path")
const os = require("node:os")
const test = require("node:test")
const { ProjectDatabase, validateSnapshot } = require("./project-database.cjs")
const { publishDatabase, fileVersion } = require("./project-publication.cjs")
const { initialChanges } = require("./test-fixtures/project.cjs")

test("write, flush and replacement failures never leave a partial official document", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-publish-test-"))
  const local = path.join(root, "local")
  await fs.mkdir(local)
  const database = new ProjectDatabase(local)
  t.after(async () => { database.close(); await fs.rm(root, { recursive: true, force: true }) })
  database.apply(initialChanges())
  const target = path.join(root, "study.rxncanvas")
  let baseline = await publishDatabase(database.db, target, null, validateSnapshot)
  database.db.exec("UPDATE project SET label = 'edited'")
  for (const stage of ["candidate", "flush", "rename", "confirmation"]) {
    await t.test(stage, async sub => {
      const originalOpen = fs.open
      if (stage === "candidate") sub.mock.method(database.db, "prepare", () => { throw new Error("disk full") })
      if (stage === "rename") sub.mock.method(fs, "rename", async () => { throw Object.assign(new Error("busy"), { code: "EBUSY" }) })
      if (stage === "flush" || stage === "confirmation") sub.mock.method(fs, "open", async (filePath, ...args) => {
        if (stage === "confirmation" && filePath === root) throw new Error("directory sync failed")
        const handle = await originalOpen(filePath, ...args)
        if (stage === "flush" && String(filePath).endsWith(".pending")) handle.sync = async () => { throw new Error("flush failed") }
        return handle
      })
      if (stage === "confirmation" && process.platform === "win32") return sub.skip("Node does not fsync directories on Windows")
      await assert.rejects(publishDatabase(database.db, target, baseline, validateSnapshot), stage === "confirmation" ? { code: "publish_uncertain" } : undefined)
      if (stage !== "confirmation") assert.deepEqual(await fileVersion(target), baseline)
      validateSnapshot(target)
      assert.equal((await fs.readdir(root)).some(name => name.endsWith(".pending")), false)
    })
  }
  baseline = await fileVersion(target)
  await publishDatabase(database.db, target, baseline, validateSnapshot)
})
