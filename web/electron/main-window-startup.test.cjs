const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const test = require("node:test")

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
