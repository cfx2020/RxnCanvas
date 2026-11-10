const crypto = require("node:crypto")
const fs = require("node:fs")
const path = require("node:path")

function runtimeFingerprint(directory) {
  const digest = crypto.createHash("sha256")
  function visit(relativeDirectory) {
    for (const name of fs.readdirSync(path.join(directory, relativeDirectory)).sort()) {
      const relativePath = path.join(relativeDirectory, name)
      const fullPath = path.join(directory, relativePath)
      const stats = fs.lstatSync(fullPath)
      if (stats.isSymbolicLink()) {
        digest.update(JSON.stringify([relativePath, "link", fs.readlinkSync(fullPath)]))
      } else if (stats.isDirectory()) {
        digest.update(JSON.stringify([relativePath, "directory"]))
        visit(relativePath)
      } else if (stats.isFile()) {
        digest.update(JSON.stringify([relativePath, "file", stats.size]))
        digest.update(fs.readFileSync(fullPath))
      } else {
        throw new Error(`Unsupported file in the bundled runtime: ${relativePath}`)
      }
    }
  }
  visit("")
  return digest.digest("hex")
}

function matchesRuntime(directory, fingerprint) {
  try {
    return fs.lstatSync(directory).isDirectory() && runtimeFingerprint(directory) === fingerprint
  } catch {
    return false
  }
}

function materializeEngineRuntime(sourceDirectory, cacheDirectory) {
  const fingerprint = runtimeFingerprint(sourceDirectory)
  const executableName = process.platform === "win32" ? "rxncanvas-engine.exe" : "rxncanvas-engine"
  fs.mkdirSync(cacheDirectory, { recursive: true, mode: 0o700 })
  for (const name of fs.readdirSync(cacheDirectory).sort()) {
    if (!name.startsWith(`${fingerprint}-`)) continue
    const directory = path.join(cacheDirectory, name)
    if (matchesRuntime(directory, fingerprint)) {
      const executablePath = path.join(directory, executableName)
      if (process.platform !== "win32") fs.chmodSync(executablePath, 0o755)
      return executablePath
    }
  }
  const stagingDirectory = fs.mkdtempSync(path.join(cacheDirectory, ".preparing-"))
  const runtimeDirectory = path.join(cacheDirectory, `${fingerprint}-${path.basename(stagingDirectory).slice(".preparing-".length)}`)
  try {
    fs.cpSync(sourceDirectory, stagingDirectory, {
      recursive: true,
      verbatimSymlinks: true,
      mode: fs.constants.COPYFILE_FICLONE,
    })
    if (runtimeFingerprint(stagingDirectory) !== fingerprint) {
      throw new Error("The bundled parser changed during startup. Please reopen RxnCanvas.")
    }
    if (process.platform !== "win32") fs.chmodSync(path.join(stagingDirectory, executableName), 0o755)
    // Never replace a published directory: another app may still load modules from it.
    fs.renameSync(stagingDirectory, runtimeDirectory)
    return path.join(runtimeDirectory, executableName)
  } finally {
    fs.rmSync(stagingDirectory, { recursive: true, force: true })
  }
}

module.exports = { materializeEngineRuntime }
