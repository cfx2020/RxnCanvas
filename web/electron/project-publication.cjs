const crypto = require("node:crypto")
const fs = require("node:fs/promises")
const path = require("node:path")

function documentError(code, message) {
  return Object.assign(new Error(message), { code })
}

function statIdentity(stat) {
  return ["dev", "ino", "size", "mtimeNs", "ctimeNs"].map(key => String(stat[key])).join(":")
}

async function assertNoSidecars(filePath) {
  for (const suffix of ["-journal", "-wal", "-shm"]) {
    try {
      await fs.lstat(filePath + suffix)
    } catch (error) {
      if (error.code === "ENOENT") continue
      throw error
    }
    throw documentError("document_needs_recovery", "The project has an unfinished database journal. Recover it before opening or replacing it.")
  }
}

async function fileVersion(filePath, { missing = false } = {}) {
  let handle
  try {
    const entry = await fs.lstat(filePath)
    if (!entry.isFile()) throw documentError("document_unavailable", "The project must be a regular local file.")
    handle = await fs.open(filePath, "r")
    const before = await handle.stat({ bigint: true })
    if (before.size > 2n * 1024n ** 3n) throw documentError("document_too_large", "Projects are limited to 2 GiB.")
    const hash = crypto.createHash("sha256")
    for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk)
    const after = await handle.stat({ bigint: true })
    const atPath = await fs.stat(filePath, { bigint: true })
    if (statIdentity(before) !== statIdentity(after) || statIdentity(before) !== statIdentity(atPath)) {
      throw documentError("document_conflict", "The project changed while being read. Retry opening it.")
    }
    return { identity: statIdentity(after), sha256: hash.digest("hex"), size: Number(after.size) }
  } catch (error) {
    if (missing && error.code === "ENOENT" && !handle) return null
    throw error
  } finally {
    await handle?.close()
  }
}

function sameVersion(left, right) {
  // File providers and native pickers may change metadata without changing the document.
  return left === null ? right === null : right !== null && left.size === right.size && left.sha256 === right.sha256
}

async function copyDocument(source, target) {
  await assertNoSidecars(source)
  const before = await fileVersion(source)
  await fs.copyFile(source, target, require("node:fs").constants.COPYFILE_EXCL)
  const after = await fileVersion(source)
  await assertNoSidecars(source)
  const copy = await fileVersion(target)
  if (!sameVersion(before, after) || copy.sha256 !== before.sha256) {
    throw documentError("document_conflict", "The project changed during opening. Open it again after synchronization finishes.")
  }
  await fs.chmod(target, 0o600)
  return after
}

async function syncFile(filePath, mode = "r+") {
  const handle = await fs.open(filePath, mode)
  try { await handle.sync() } finally { await handle.close() }
}

async function syncDirectory(directory) {
  // Windows does not expose a directory fsync through Node.
  if (process.platform === "win32") return
  await syncFile(directory, "r")
}

async function replaceCandidate(candidate, target, expected) {
  const delays = process.platform === "win32" ? [60, 150, 350] : []
  for (let attempt = 0; ; attempt++) {
    await assertNoSidecars(target)
    const current = await fileVersion(target, { missing: true })
    if (!sameVersion(expected, current)) {
      throw documentError("document_conflict", "The project file was changed, moved, or deleted outside this window. Your edits are preserved. Use Save As to keep your version.")
    }
    try {
      await fs.rename(candidate, target)
      return
    } catch (error) {
      if (!["EBUSY", "EPERM", "EACCES"].includes(error.code) || attempt >= delays.length) throw error
      await new Promise(resolve => setTimeout(resolve, delays[attempt]))
    }
  }
}

async function publishDatabase(db, target, expected, validate) {
  const directory = path.dirname(target)
  const candidate = path.join(directory, `.${path.basename(target)}.${crypto.randomUUID()}.pending`)
  let replaced = false
  try {
    await assertNoSidecars(target)
    db.prepare("VACUUM INTO ?").run(candidate)
    validate(candidate)
    await fs.chmod(candidate, 0o600)
    await syncFile(candidate)
    const snapshot = await fileVersion(candidate)
    await replaceCandidate(candidate, target, expected)
    replaced = true
    await syncDirectory(directory)
    const published = await fileVersion(target)
    if (published.sha256 !== snapshot.sha256) throw new Error("The saved file was replaced externally before confirmation.")
    return published
  } catch (error) {
    if (replaced) {
      throw documentError("publish_uncertain", "The replacement completed, but the saved file could not be confirmed. Your edits are preserved; use Save As before reopening. " + error.message)
    }
    throw error
  } finally {
    await fs.rm(candidate, { force: true }).catch(() => {})
  }
}

module.exports = { assertNoSidecars, copyDocument, documentError, fileVersion, publishDatabase, sameVersion, statIdentity }
