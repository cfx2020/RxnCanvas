const assert = require("node:assert/strict")
const { createHash } = require("node:crypto")
const fs = require("node:fs")
const path = require("node:path")
const { test } = require("node:test")

const webRoot = path.resolve(__dirname, "..")
const archive = "vendor/ketcher-standalone-3.15.0-rxncanvas.tgz"
const provenanceFile = path.join(webRoot, "vendor/indigo-build.json")

function hash(file, algorithm = "sha256", encoding = "hex") {
  return createHash(algorithm).update(fs.readFileSync(file)).digest(encoding)
}

test("the vendored editor matches the tested Indigo patch", () => {
  const provenance = JSON.parse(fs.readFileSync(provenanceFile, "utf8"))
  assert.equal(provenance.indigoRevision, "cef4a114566e1c0d1d9909768954c3d73f656319")
  assert.equal(provenance.ketcherRevision, "c9ec64c2151ef36b2b10863e6a243b87cd1b7d12")
  assert.equal(provenance.sdkVersion, "3.1.60")
  assert.equal(hash(path.join(webRoot, "patches/indigo/indigo-1.43.0.patch")), provenance.patchSha256)
  assert.equal(hash(path.join(webRoot, "patches/indigo/ketcher-3.15.0.patch")), provenance.ketcherPatchSha256)
  assert.equal(hash(path.join(webRoot, "patches/indigo/layout-outline.test.cpp")), provenance.regressionSha256)
  assert.equal(hash(path.join(webRoot, archive)), provenance.standalonePackageSha256)
})

test("the application installs the patched rendering and non-rendering WASM assets", () => {
  const provenance = JSON.parse(fs.readFileSync(provenanceFile, "utf8"))
  const packageJson = JSON.parse(fs.readFileSync(path.join(webRoot, "package.json"), "utf8"))
  const lock = JSON.parse(fs.readFileSync(path.join(webRoot, "package-lock.json"), "utf8"))
  assert.equal(packageJson.devDependencies["ketcher-standalone"], `file:${archive}`)
  const installed = lock.packages["node_modules/ketcher-standalone"]
  assert.equal(installed.resolved, `file:${archive}`)
  assert.equal(installed.integrity, `sha512-${hash(path.join(webRoot, archive), "sha512", "base64")}`)
  assert.deepEqual(Object.keys(provenance.assets).sort(), [
    `binaryWasm/indigo-ketcher-${provenance.indigoPackageVersion}.wasm`,
    `binaryWasmNoRender/indigo-ketcher-norender-${provenance.indigoPackageVersion}.wasm`,
    "main.js",
  ])
  for (const [asset, expected] of Object.entries(provenance.assets)) {
    assert.equal(hash(path.join(webRoot, "node_modules/ketcher-standalone/dist", asset)), expected)
  }
})
