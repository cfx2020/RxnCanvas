const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const test = require("node:test")
const { recordRecentProjectState, removeRecentProjectState } = require("./recent-projects.cjs")

const mainPath = path.join(__dirname, "main.cjs")
const mainSource = fs.readFileSync(mainPath, "utf8")

function restoreHarness(t, paths, open) {
  const restore = mainSource.match(/async function restoreRecentProjectPayloads\([^)]*\) \{[\s\S]*?\n\}/)?.[0]
  assert.ok(restore, "restoreRecentProjectPayloads missing")
  const dependencies = {
    fs: { stat: async () => ({ isFile: () => true }) },
    startupRestoreProjectPaths: () => paths,
    readProjectPackageWithValidation: open,
    removeRecentProjectState,
    recordRecentProjectState,
    runtimeProjectComparisonKey: (value) => value,
    persistRecentProjects: t.mock.fn(),
    installApplicationMenu: t.mock.fn(),
  }
  const harness = new Function(...Object.keys(dependencies), `
    let projectDocuments = {}
    let recentProjectPaths = startupRestoreProjectPaths()
    let activeProjectPath = recentProjectPaths[0]
    ${restore}
    return {
      restore: restoreRecentProjectPayloads,
      replaceWindow: () => { projectDocuments = {} },
      recent: () => recentProjectPaths,
    }
  `)(...Object.values(dependencies))
  return { ...harness, persist: dependencies.persistRecentProjects, menu: dependencies.installApplicationMenu }
}

test("startup restore removes invalid paths once and returns the active project last", async t => {
  const active = path.resolve("active.rxncanvas")
  const other = path.resolve("other.rxncanvas")
  const harness = restoreHarness(t, [active, "bad.txt", other, "old.zip"], async filePath => ({
    projectId: path.basename(filePath, ".rxncanvas"),
    projectDirectory: path.join(filePath, "session"),
  }))
  const restored = await harness.restore()
  assert.deepEqual(restored.map(({ projectId, projectDirectory }) => [projectId, projectDirectory]), [
    ["other", path.join(other, "session")],
    ["active", path.join(active, "session")],
  ])
  assert.deepEqual(harness.recent(), [active, other])
  assert.equal(harness.persist.mock.callCount(), 1)
  assert.equal(harness.menu.mock.callCount(), 1)
})

test("an old window discards restored projects after its session is replaced", async t => {
  const opened = Promise.withResolvers()
  const harness = restoreHarness(t, ["/saved.rxncanvas"], () => opened.promise)
  const restoring = harness.restore()
  await Promise.resolve()
  harness.replaceWindow()
  opened.resolve({ projectId: "old", projectDirectory: "/old-session" })
  assert.deepEqual(await restoring, [])
  assert.equal(harness.persist.mock.callCount(), 0)
})

test("application readiness loads preferences and recent projects concurrently", () => {
  const readyBody = mainSource.match(/app\.whenReady\(\)\.then\(async \(\) => \{([\s\S]*?)\n\}\)/)?.[1]
  assert.ok(readyBody, "app.whenReady callback missing")
  assert.match(readyBody, /const \[preferences, recentProjectState\] = await Promise\.all\(\[/)
  assert.match(readyBody, /loadPreferences\(userDataDirectory\(\)\)/)
  assert.match(readyBody, /loadRecentProjectsState\(recentProjectsStorePath\)/)
})
