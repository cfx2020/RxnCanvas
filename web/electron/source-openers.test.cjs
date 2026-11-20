const assert = require("node:assert/strict")
const fs = require("node:fs/promises")
const test = require("node:test")
const { defaultAppCandidates, resolveSourceOpenerApps } = require("./source-openers.cjs")

test("detects the requested Gaussian defaults on macOS and Windows", async (t) => {
  for (const [platform, expected] of [
    ["darwin", "/Applications/gview.app"],
    ["win32", "C:\\g16w\\gview.exe"],
  ]) {
    await t.test(platform, async (t) => {
      assert.equal(defaultAppCandidates("gaussian", platform)[0], expected)
      t.mock.method(fs, "stat", async (appPath) => {
        if (appPath !== expected) throw new Error("ENOENT")
        return { isFile: () => platform === "win32", isDirectory: () => platform === "darwin" }
      })
      const icons = []
      const apps = await resolveSourceOpenerApps({
        platform, preferences: {},
        getIconDataUrl: async (appPath) => {
          icons.push(appPath)
          return "data:image/png;base64,icon"
        },
      })
      assert.deepEqual(apps.gaussian, { appPath: expected, label: "gview", iconDataUrl: "data:image/png;base64,icon" })
      assert.equal(apps.text, null)
      assert.deepEqual(icons, [expected])
    })
  }
})

test("shows only available applications, honors a chosen app, and tolerates missing icons", async (t) => {
  const chosen = "/Applications/My Viewer.app"
  const available = new Set([chosen, "/Applications/gview.app"])
  t.mock.method(fs, "stat", async (appPath) => {
    if (!available.has(appPath)) throw new Error("ENOENT")
    return { isFile: () => false, isDirectory: () => true }
  })
  const options = {
    platform: "darwin",
    preferences: { sourceOpeners: { gaussian: { appPath: chosen, label: "My Viewer" } } },
    getIconDataUrl: async () => { throw new Error("No icon") },
  }
  assert.deepEqual((await resolveSourceOpenerApps(options)).gaussian, { appPath: chosen, label: "My Viewer" })
  available.delete(chosen)
  assert.deepEqual((await resolveSourceOpenerApps(options)).gaussian, { appPath: "/Applications/gview.app", label: "gview" })
  available.clear()
  assert.deepEqual(await resolveSourceOpenerApps(options), { gaussian: null, text: null })
})
