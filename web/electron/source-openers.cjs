const childProcess = require("node:child_process")
const fs = require("node:fs/promises")
const os = require("node:os")
const path = require("node:path")
const { promisify } = require("node:util")

const execFile = promisify(childProcess.execFile)

function sourceOpenerProfile(payload) {
  const sourceKind = String(payload?.sourceKind || payload?.kind || "").toLowerCase()
  const parserId = String(payload?.parserId || "").toLowerCase()
  const name = String(payload?.name || "").toLowerCase()
  if (sourceKind.includes("gaussian") || parserId.includes("gaussian") || /\.(log|gjf|com)$/.test(name)) return "gaussian"
  return "text"
}

async function resolveOpenerApp({ profile, preferences, platform }) {
  const configured = preferences?.sourceOpeners?.[profile]?.appPath
  if (configured && await isUsableAppPath(configured, platform)) {
    return { appPath: configured, label: preferences.sourceOpeners[profile].label || appLabel(configured) }
  }
  for (const candidate of defaultAppCandidates(profile, platform)) {
    if (await isUsableAppPath(candidate, platform)) return { appPath: candidate, label: appLabel(candidate) }
  }
  return null
}

async function resolveSourceOpenerApps({ preferences, platform, getIconDataUrl }) {
  const entries = await Promise.all(["gaussian", "text"].map(async (profile) => {
    const application = await resolveOpenerApp({ profile, preferences, platform })
    if (!application) return [profile, null]
    try {
      const iconDataUrl = await getIconDataUrl(application.appPath)
      if (iconDataUrl) application.iconDataUrl = iconDataUrl
    } catch {
      // A missing icon must not hide an otherwise usable application.
    }
    return [profile, application]
  }))
  return Object.fromEntries(entries)
}

async function macApplicationIconDataUrl(appPath) {
  const { stdout } = await execFile("/usr/bin/plutil", [
    "-extract", "CFBundleIconFile", "raw", "-o", "-", path.join(appPath, "Contents", "Info.plist"),
  ], { timeout: 3000 })
  const iconName = path.basename(stdout.trim())
  if (!iconName) return null
  const iconPath = path.join(appPath, "Contents", "Resources", path.extname(iconName) ? iconName : `${iconName}.icns`)
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-app-icon-"))
  try {
    const output = path.join(directory, "icon.png")
    await execFile("/usr/bin/sips", ["-s", "format", "png", "-Z", "40", iconPath, "--out", output], { timeout: 3000 })
    return `data:image/png;base64,${(await fs.readFile(output)).toString("base64")}`
  } finally {
    await fs.rm(directory, { recursive: true, force: true })
  }
}

async function isUsableAppPath(appPath, platform = process.platform) {
  const platformPath = platform === "win32" ? path.win32 : path.posix
  if (typeof appPath !== "string" || !platformPath.isAbsolute(appPath)) return false
  try {
    const stats = await fs.stat(appPath)
    return stats.isFile() || stats.isDirectory()
  } catch {
    return false
  }
}

function defaultAppCandidates(profile, platform = process.platform) {
  if (profile === "gaussian") {
    if (platform === "darwin") return ["/Applications/gview.app", "/Applications/GaussView 6.app", "/Applications/GaussView.app", "/Applications/GaussView 5.app"]
    if (platform === "win32") {
      return [
        "C:\\g16w\\gview.exe",
        "C:\\Program Files\\Gaussian\\GaussView 6.0\\gview.exe",
        "C:\\Program Files\\Gaussian\\GaussView 6\\gview.exe",
        "C:\\G09W\\gview.exe",
      ]
    }
    return ["/usr/local/bin/gview", "/usr/bin/gview", "/opt/gaussian/gview/gview"]
  }
  if (platform === "darwin") return ["/System/Applications/TextEdit.app", "/Applications/TextEdit.app"]
  if (platform === "win32") return ["C:\\Windows\\System32\\notepad.exe"]
  return ["/usr/bin/gedit", "/usr/bin/kate", "/usr/bin/xdg-open"]
}

function openFileWithApp({ appPath, filePath, platform = process.platform }) {
  return new Promise((resolve) => {
    const command = platform === "darwin" ? "/usr/bin/open" : appPath
    const args = platform === "darwin" ? ["-a", appPath, filePath] : [filePath]
    const child = childProcess.spawn(command, args, {
      detached: true,
      stdio: "ignore",
      shell: false,
      windowsHide: true,
    })
    child.once("error", (error) => resolve({ ok: false, error: error.message }))
    child.once("spawn", () => {
      child.unref()
      resolve({ ok: true })
    })
  })
}

function appLabel(appPath) {
  return path.win32.basename(appPath).replace(/\.(app|exe)$/i, "")
}

module.exports = {
  appLabel,
  defaultAppCandidates,
  macApplicationIconDataUrl,
  openFileWithApp,
  resolveOpenerApp,
  resolveSourceOpenerApps,
  sourceOpenerProfile,
}
