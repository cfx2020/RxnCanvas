const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")

function localWorkspace(directory) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  const resolved = fs.realpathSync(directory)
  const key = value => path.resolve(value).replaceAll("\\", "/").toLowerCase()
  const roots = [
    path.join(os.homedir(), "Documents"), path.join(os.homedir(), "Desktop"),
    path.join(os.homedir(), "Library", "CloudStorage"), path.join(os.homedir(), "Library", "Mobile Documents"),
    ...Object.entries(process.env).filter(([name]) => /^OneDrive/i.test(name)).map(([, value]) => value),
  ].filter(Boolean).map(root => key(fs.existsSync(root) ? fs.realpathSync(root) : root))
  const canonical = key(resolved)
  if (canonical.startsWith("//") || /\/(onedrive(?: - [^/]+)?|cloudstorage|mobile documents)(\/|$)/i.test(canonical)
    || roots.some(root => canonical === root || canonical.startsWith(root + "/"))) {
    throw new Error("The editing workspace must be in local application storage outside synchronized folders. The project document can still be saved to OneDrive.")
  }
  return resolved
}

module.exports = { localWorkspace }
