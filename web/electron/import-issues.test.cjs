const assert = require("node:assert/strict")
const test = require("node:test")
const { buildImportIssueDialog } = require("./import-issues.cjs")

test("dependency failures share a short summary while copied diagnostics keep every file", () => {
  const entries = Array.from({ length: 40 }, (_, index) => ({
    fileName: `calculation-${index}.log`,
    code: "cclib_unavailable",
    message: `Importing the numpy C-extensions failed.\n${"diagnostic line\n".repeat(40)}detail-${index}`,
  }))
  const { options, fullDetail } = buildImportIssueDialog({ entries })
  assert.ok(options.detail.length < 400)
  assert.equal(options.detail.match(/Restart RxnCanvas/g).length, 1)
  assert.match(options.detail, /38 more files/)
  assert.deepEqual(options.buttons, ["OK", "Copy details"])
  for (const entry of entries) {
    assert.ok(fullDetail.includes(entry.fileName))
    assert.ok(fullDetail.includes(entry.message))
  }
})

test("mixed errors with long filenames and multiline messages fit in a bounded dialog", () => {
  const entries = Array.from({ length: 20 }, (_, index) => ({
    fileName: `${"very-long-name".repeat(30)}-${index}.log`,
    message: `Failure ${index}\n${"traceback\n".repeat(100)}`,
  }))
  const { options, fullDetail } = buildImportIssueDialog({ entries })
  assert.ok(options.detail.length < 1000)
  assert.ok(options.detail.split("\n").length < 12)
  assert.match(options.detail, /17 more errors/)
  assert.ok(fullDetail.includes(entries.at(-1).fileName))
})

test("empty reports are skipped and unsupported formats retain the warning title", () => {
  assert.equal(buildImportIssueDialog({ entries: [null] }), null)
  const { options } = buildImportIssueDialog({ entries: [{ code: "unsupported_format" }] })
  assert.equal(options.type, "warning")
  assert.equal(options.message, "Unsupported import format")
  assert.match(options.detail, /Source file/)
})
