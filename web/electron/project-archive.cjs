const crypto = require("node:crypto")
const fsSync = require("node:fs")
const fs = require("node:fs/promises")
const path = require("node:path")
const { once } = require("node:events")
const { Transform } = require("node:stream")
const { finished, pipeline } = require("node:stream/promises")
const zlib = require("node:zlib")
const { Zip } = require("fflate")
const yauzl = require("yauzl")

async function fileFingerprint(filePath) {
  const stat = await fs.stat(filePath, { bigint: true })
  if (!stat.isFile()) throw new Error(`Project path is not a file: ${filePath}`)
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":")
}

async function verifiedArchiveFingerprint(archivePath, checksum) {
  const before = await fileFingerprint(archivePath)
  const hash = crypto.createHash("sha256")
  for await (const chunk of fsSync.createReadStream(archivePath)) hash.update(chunk)
  const after = await fileFingerprint(archivePath)
  return before === after && hash.digest("hex") === checksum ? after : null
}

async function openReusableArchive(archive) {
  if (!archive?.path) return null
  let zip
  try {
    if (await fileFingerprint(archive.path) !== archive.fingerprint) return null
    zip = await yauzl.openPromise(archive.path, { autoClose: false, strictFileNames: true })
    if (await fileFingerprint(archive.path) === archive.fingerprint) return zip
  } catch {
    // The editing workspace remains authoritative if the saved file was moved or changed.
  }
  zip?.close()
  return null
}

async function archiveSourceEntries(archivePath) {
  const zip = await yauzl.openPromise(archivePath, { strictFileNames: true })
  const entries = new Map()
  for await (const entry of zip.eachEntry()) {
    if (entry.fileName.startsWith("sources/") && !entry.fileName.endsWith("/")) entries.set(entry.fileName, entry)
  }
  return entries
}

async function* workspaceEntries(directory, prefix = "") {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const name = `${prefix}${entry.name}`
    const absolutePath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      yield { name: `${name}/`, absolutePath, directory: true }
      yield* workspaceEntries(absolutePath, `${name}/`)
    } else if (entry.isFile()) {
      yield { name, absolutePath, directory: false }
    } else {
      throw new Error(`Unsupported file type in project: ${name}`)
    }
  }
}

// ZIP headers and the central directory belong to fflate; native zlib handles new payloads.
async function writeWorkspaceArchive(projectDirectory, targetPath, excludedPaths, sources, archive) {
  const reusable = await openReusableArchive(archive)
  const output = fsSync.createWriteStream(targetPath, { flags: "wx" })
  const completed = finished(output)
  completed.catch(() => {})
  let drain
  let writtenBytes = 0
  const archiveHash = crypto.createHash("sha256")
  const zip = new Zip((error, data, final) => {
    if (error) throw error
    writtenBytes += data.length
    if (writtenBytes > 2 * 1024 * 1024 * 1024) throw new Error("RxnCanvas project archive exceeds 2 GiB.")
    archiveHash.update(data)
    if (!output.write(data) && !drain) {
      drain = once(output, "drain")
      drain.catch(() => {})
    }
    if (final) output.end()
  })
  const flush = async () => {
    if (drain) { await drain; drain = null }
    if (output.errored) throw output.errored
  }
  const fingerprints = new Map()
  try {
    for await (const { name, absolutePath, directory } of workspaceEntries(projectDirectory)) {
      if (excludedPaths.has(path.resolve(absolutePath))) continue
      if (name.startsWith("sources/") && !directory && !sources.has(name)) continue
      const before = directory ? null : await fileFingerprint(absolutePath)
      const previous = reusable && archive.entries.get(name)
      const reuse = previous?.fingerprint === before ? previous.entry : null
      const input = { filename: name, compression: directory ? 0 : reuse?.compressionMethod ?? 8, size: 0, crc: 0 }
      zip.add(input)
      await flush()
      if (!directory) {
        if (reuse) {
          input.size = reuse.uncompressedSize
          input.crc = reuse.crc32
          const stream = await reusable.openReadStreamPromise(reuse, { decodeFileData: false })
          for await (const chunk of stream) {
            input.ondata(null, chunk, false)
            await flush()
          }
        } else {
          const hash = crypto.createHash("sha256")
          const meter = new Transform({
            transform(chunk, _encoding, callback) {
              input.size += chunk.length
              input.crc = zlib.crc32(chunk, input.crc)
              hash.update(chunk)
              callback(null, chunk)
            },
          })
          await pipeline(fsSync.createReadStream(absolutePath), meter, zlib.createDeflateRaw({ level: 6 }), async (stream) => {
            for await (const chunk of stream) {
              input.ondata(null, chunk, false)
              await flush()
            }
          })
          const checksum = `sha256:${hash.digest("hex")}`
          const source = sources.get(name)
          if (source?.checksum && source.checksum !== checksum) throw new Error(`Source file changed while saving: ${name}`)
        }
        if (await fileFingerprint(absolutePath) !== before) throw new Error(`Project file changed while saving: ${name}`)
        if (sources.has(name)) fingerprints.set(name, before)
      }
      input.ondata(null, new Uint8Array(0), true)
      await flush()
    }
    if (reusable && await fileFingerprint(archive.path) !== archive.fingerprint) throw new Error("The saved project changed while saving. Try saving again.")
    zip.end()
    await completed
    return { fingerprints, checksum: archiveHash.digest("hex") }
  } catch (error) {
    zip.terminate()
    output.destroy()
    await completed.catch(() => {})
    throw error
  } finally {
    reusable?.close()
  }
}

module.exports = { archiveSourceEntries, fileFingerprint, verifiedArchiveFingerprint, writeWorkspaceArchive }
