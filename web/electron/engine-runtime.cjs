const crypto = require("node:crypto")
const fs = require("node:fs")
const path = require("node:path")

function runtimeFingerprint(directory) {
  const digest = crypto.createHash("sha256")
  for (const { relativePath, fullPath, stats } of runtimeEntries(directory)) {
    if (stats.isSymbolicLink()) {
      digest.update(JSON.stringify([relativePath, "link", fs.readlinkSync(fullPath)]))
    } else if (stats.isDirectory()) {
      digest.update(JSON.stringify([relativePath, "directory"]))
    } else {
      digest.update(JSON.stringify([relativePath, "file", stats.size]))
      digest.update(fs.readFileSync(fullPath))
    }
  }
  return digest.digest("hex")
}

function* runtimeEntries(directory, relativeDirectory = "") {
  for (const name of fs.readdirSync(path.join(directory, relativeDirectory)).sort()) {
    const relativePath = path.join(relativeDirectory, name)
    const fullPath = path.join(directory, relativePath)
    const stats = fs.lstatSync(fullPath)
    if (!stats.isSymbolicLink() && !stats.isDirectory() && !stats.isFile()) {
      throw new Error(`Unsupported file in the bundled runtime: ${relativePath}`)
    }
    yield { relativePath, fullPath, stats }
    if (stats.isDirectory()) yield* runtimeEntries(directory, relativePath)
  }
}

function fileFingerprint(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex")
}

function matchesFile(filePath, fingerprint, mode) {
  try {
    const stats = fs.lstatSync(filePath)
    return stats.isFile()
      && (process.platform === "win32" || (stats.mode & 0o777) === mode)
      && fileFingerprint(filePath) === fingerprint
  } catch {
    return false
  }
}

function materializeRuntimeFile(sourcePath, targetPath, objectsDirectory, previousPath, mode) {
  const fingerprint = fileFingerprint(sourcePath)
  const objectPath = path.join(objectsDirectory, `${fingerprint}-${mode.toString(8)}`)
  if (!matchesFile(objectPath, fingerprint, mode)) {
    if (previousPath && matchesFile(previousPath, fingerprint, mode)) {
      fs.linkSync(previousPath, targetPath)
    } else {
      fs.copyFileSync(sourcePath, targetPath, fs.constants.COPYFILE_FICLONE)
      fs.chmodSync(targetPath, mode)
      if (!matchesFile(targetPath, fingerprint, mode)) {
        throw new Error("The bundled parser changed during startup. Please reopen RxnCanvas.")
      }
    }
    try {
      // Publish a complete file without replacing another app's concurrent publication.
      fs.linkSync(targetPath, objectPath)
    } catch (error) {
      if (error.code !== "EEXIST") throw error
      if (!matchesFile(objectPath, fingerprint, mode)) {
        // Repair by replacing the directory entry, never by writing through shared links.
        fs.renameSync(targetPath, objectPath)
      }
    }
    if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath)
  }
  fs.linkSync(objectPath, targetPath)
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
  const executableRelativePath = process.platform === "darwin"
    ? path.join("Contents", "MacOS", "rxncanvas-engine")
    : process.platform === "win32" ? "rxncanvas-engine.exe" : "rxncanvas-engine"
  fs.mkdirSync(cacheDirectory, { recursive: true, mode: 0o700 })
  const existingNames = fs.readdirSync(cacheDirectory).sort()
  for (const name of existingNames) {
    if (!name.startsWith(`${fingerprint}-`)) continue
    const directory = path.join(cacheDirectory, name)
    if (matchesRuntime(directory, fingerprint)) {
      const executablePath = path.join(directory, executableRelativePath)
      if (process.platform !== "win32") fs.chmodSync(executablePath, 0o755)
      return executablePath
    }
  }
  const previousName = existingNames.find((name) => {
    const match = /^([a-f0-9]{64})-/.exec(name)
    return match && matchesRuntime(path.join(cacheDirectory, name), match[1])
  })
  const previousDirectory = previousName ? path.join(cacheDirectory, previousName) : null
  const objectsDirectory = path.join(cacheDirectory, "objects")
  fs.mkdirSync(objectsDirectory, { recursive: true, mode: 0o700 })
  const stagingDirectory = fs.mkdtempSync(path.join(cacheDirectory, ".preparing-"))
  const runtimeDirectory = path.join(cacheDirectory, `${fingerprint}-${path.basename(stagingDirectory).slice(".preparing-".length)}${process.platform === "darwin" ? ".app" : ""}`)
  try {
    for (const { relativePath, fullPath, stats } of runtimeEntries(sourceDirectory)) {
      const targetPath = path.join(stagingDirectory, relativePath)
      if (stats.isSymbolicLink()) {
        fs.symlinkSync(fs.readlinkSync(fullPath), targetPath)
      } else if (stats.isDirectory()) {
        fs.mkdirSync(targetPath)
      } else {
        materializeRuntimeFile(
          fullPath,
          targetPath,
          objectsDirectory,
          previousDirectory ? path.join(previousDirectory, relativePath) : null,
          relativePath === executableRelativePath && process.platform !== "win32" ? 0o755 : stats.mode & 0o777,
        )
      }
    }
    if (runtimeFingerprint(stagingDirectory) !== fingerprint) {
      throw new Error("The bundled parser changed during startup. Please reopen RxnCanvas.")
    }
    if (process.platform !== "win32") fs.chmodSync(path.join(stagingDirectory, executableRelativePath), 0o755)
    // Never replace a published directory: another app may still load modules from it.
    fs.renameSync(stagingDirectory, runtimeDirectory)
    return path.join(runtimeDirectory, executableRelativePath)
  } finally {
    fs.rmSync(stagingDirectory, { recursive: true, force: true })
  }
}

module.exports = { materializeEngineRuntime }
