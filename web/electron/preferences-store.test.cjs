const assert = require("node:assert/strict")
const fs = require("node:fs/promises")
const os = require("node:os")
const path = require("node:path")
const test = require("node:test")
const { loadPreferences, patchPreferences } = require("./preferences-store.cjs")

test("autosave defaults off and persists explicit changes across reloads", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-preferences-test-"))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  assert.equal((await loadPreferences(root)).autosaveEnabled, false)
  await patchPreferences(root, { autosaveEnabled: true })
  assert.equal((await loadPreferences(root)).autosaveEnabled, true)
  await patchPreferences(root, { autosaveEnabled: false })
  assert.equal((await loadPreferences(root)).autosaveEnabled, false)
})

test("concurrent setting changes preserve the structure choice and other preferences", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-preferences-test-"))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  assert.equal((await loadPreferences(root)).abbreviateGroups, true)
  await Promise.all([
    patchPreferences(root, { autosaveEnabled: true }),
    patchPreferences(root, { appearance: "dark" }),
    patchPreferences(root, { energyOutputUnit: "kj/mol" }),
    patchPreferences(root, { energyDecimalPlaces: 0 }),
    patchPreferences(root, { abbreviateGroups: false }),
  ])
  assert.deepEqual(await loadPreferences(root), {
    schemaVersion: 1, autosaveEnabled: true, appearance: "dark",
    energyOutputUnit: "kj/mol", energyDecimalPlaces: 0, abbreviateGroups: false, sourceOpeners: {},
  })
  await patchPreferences(root, { energyDecimalPlaces: null })
  assert.equal((await loadPreferences(root)).energyDecimalPlaces, null)
  await patchPreferences(root, { abbreviateGroups: true })
  assert.equal((await loadPreferences(root)).abbreviateGroups, true)
})
