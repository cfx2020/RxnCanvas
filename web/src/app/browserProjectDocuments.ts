import { parseProjectPackage, stringifyProjectPackage } from "../domain/projectPackages"
import { downloadData } from "./browserDownloads"

const maxExpandedBytes = 512 * 1024 * 1024
const sourceBlobs = new Map<string, Map<string, Blob>>()

export function rememberBrowserProjectSource(projectId: string, sourceId: string, file: Blob) {
  let sources = sourceBlobs.get(projectId)
  if (!sources) { sources = new Map(); sourceBlobs.set(projectId, sources) }
  sources.set(sourceId, file)
}

export function forgetBrowserProject(projectId: string) {
  sourceBlobs.delete(projectId)
}

export async function browserProjectArchive(content: string): Promise<{ bytes: Uint8Array; content: string }> {
  const project = parseProjectPackage(content)
  if (!project) throw new Error("Invalid RxnCanvas project.")
  const { zip, strToU8 } = await import("fflate")
  const entries: Record<string, Uint8Array> = Object.create(null)
  let total = 0
  project.files = await Promise.all(project.files.map(async (file, index) => {
    const original = sourceBlobs.get(project.project.id)?.get(file.id)
    if (!original) throw new Error(`The original file ${file.name} is unavailable. Reimport it before saving.`)
    total += original.size
    if (total > maxExpandedBytes) throw new Error("Browser projects are limited to 512 MB. Use the desktop app for larger projects.")
    const storedPath = `sources/${index + 1}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`
    entries[storedPath] = new Uint8Array(await original.arrayBuffer())
    const { sourcePath: _sourcePath, ...persisted } = file
    return { ...persisted, storedPath, size: original.size }
  }))
  const savedContent = `${stringifyProjectPackage(project)}\n`
  entries[".rxncanvas/project.json"] = strToU8(savedContent)
  entries[".rxncanvas/manifest.json"] = strToU8(JSON.stringify({ schemaVersion: 1, projectId: project.project.id, files: project.files.map(({ id, name, storedPath, size, checksum }) => ({ id, name, path: storedPath, size, checksum })) }))
  const bytes = await new Promise<Uint8Array>((resolve, reject) => zip(entries, { level: 6 }, (error, data) => error ? reject(error) : resolve(data)))
  return { bytes, content: savedContent }
}

export async function openBrowserProjectArchive(file: File): Promise<string> {
  if (file.size > maxExpandedBytes) throw new Error("Browser projects are limited to 512 MB.")
  const { unzip, strFromU8 } = await import("fflate")
  let expanded = 0
  let count = 0
  const paths = new Set<string>()
  const bytes = new Uint8Array(await file.arrayBuffer())
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(bytes, { filter: (entry) => {
      const name = entry.name
      const key = name.toLowerCase()
      expanded += entry.originalSize
      if (++count > 20000 || expanded > maxExpandedBytes || paths.has(key)
        || name.startsWith("/") || name.includes("\\") || name.split("/").some((part) => part === ".." || part === ".")
        || !Number.isSafeInteger(entry.originalSize) || entry.originalSize < 0) {
        throw new Error("The project archive contains unsafe paths or exceeds browser limits.")
      }
      paths.add(key)
      return name === ".rxncanvas/project.json" || name.startsWith("sources/")
    } }, (error, data) => error ? reject(error) : resolve(data))
  })
  const state = entries[".rxncanvas/project.json"]
  if (!state || state.length > 64 * 1024 * 1024) throw new Error("The project archive has no readable project data.")
  const project = parseProjectPackage(strFromU8(state))
  if (!project) throw new Error("Invalid RxnCanvas project.")
  if (sourceBlobs.has(project.project.id)) project.project.id = `project-${crypto.randomUUID()}`
  const sources = new Map<string, Blob>()
  for (const source of project.files) {
    const data = source.storedPath?.startsWith("sources/") ? entries[source.storedPath] : null
    if (!data) throw new Error(`The original file ${source.name} is missing from the project.`)
    delete source.sourcePath
    sources.set(source.id, new Blob([new Uint8Array(data).buffer]))
  }
  sourceBlobs.set(project.project.id, sources)
  return stringifyProjectPackage(project)
}

export async function saveBrowserProject(content: string, defaultName: string) {
  const archive = await browserProjectArchive(content)
  downloadData(defaultName, archive.bytes, "application/zip")
  return { canceled: false, content: archive.content, filePath: defaultName }
}
