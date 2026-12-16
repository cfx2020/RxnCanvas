const fs = require("node:fs/promises")
const path = require("node:path")
const { statIdentity } = require("./project-publication.cjs")

const maxSourceBytes = 512 * 1024 * 1024

async function snapshotSource(sourcePath, targetPath) {
  const handle = await fs.open(sourcePath, "r")
  try {
    const before = await handle.stat({ bigint: true })
    if (!before.isFile() || before.size > BigInt(maxSourceBytes)) throw new Error("Source files are limited to 512 MiB.")
    const bytes = await handle.readFile()
    const after = await handle.stat({ bigint: true })
    const atPath = await fs.stat(sourcePath, { bigint: true })
    const changed = () => new Error("The source changed while importing. Wait for the download to finish, then import it again.")
    if (bytes.length !== Number(before.size) || bytes.length !== Number(after.size) || bytes.length !== Number(atPath.size)) throw changed()
    if (statIdentity(before) !== statIdentity(after) || statIdentity(after) !== statIdentity(atPath)) {
      // Download providers can update metadata when the file is first read.
      const current = await fs.readFile(sourcePath)
      const verified = await fs.stat(sourcePath, { bigint: true })
      if (statIdentity(atPath) !== statIdentity(verified) || !bytes.equals(current)) throw changed()
    }
    await fs.mkdir(path.dirname(targetPath), { recursive: true })
    await fs.writeFile(targetPath, bytes, { flag: "wx", mode: 0o400 })
    return { size: bytes.length, identity: statIdentity(await fs.stat(targetPath, { bigint: true })) }
  } finally {
    await handle.close()
  }
}

module.exports = { snapshotSource }
