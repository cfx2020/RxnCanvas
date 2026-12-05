import { GRAPH_TABLES, assignPositions, decodeOverview, diffRows, graphRows, sourceRows, type GraphRows, type OverviewRows, type DetailPart, type DetailRows, type DocumentChanges } from "../../shared/project-rows.mjs"
import { buildProjectPackage, normalizeSourceFileForPersistence, parseProjectPackage, stringifyProjectPackage, type SourceFile, type RxnCanvasProjectPackage } from "../domain/projectPackages"
import type { ProjectPackageSerializationInput, ProjectValidationPayload } from "./projectPackageWorkflow"
import type { ProjectPackageOpenPayload, ProjectPackageSaveResult, RxnCanvasDesktopApi } from "./appRuntimeEffects"
import { downloadData } from "./browserDownloads"

export type StorageOpenResult = { canceled: true } | {
  canceled?: false
  projectId: string
  overview?: OverviewRows
  revision?: number
  alreadyOpen?: boolean
  filePath?: string | null
  projectDirectory?: string | null
}
export type StorageSaveResult = ProjectPackageSaveResult & { applied?: boolean; revision?: number; error?: { code: string; message: string } }
type Session = { rows: GraphRows; revision: number; images: Map<string, Uint8Array>; sourcePositions: Map<string, number>; imageNames: Set<string> }
const sessions: Map<string, Session> = import.meta.hot?.data?.sessions ?? new Map()
const creations: Map<string, Promise<Session>> = import.meta.hot?.data?.creations ?? new Map()
if (import.meta.hot?.data) import.meta.hot.dispose(data => {
  data.sessions = sessions
  data.creations = creations
})

export async function browserDocumentRequest<T>(operation: string, payload: unknown): Promise<T> {
  const response = await fetch("/api/project/" + operation, {
    method: "POST", headers: { "content-type": "application/json", "x-rxncanvas-request": "1" },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(180000),
  })
  const result = await response.json()
  if (!response.ok || !result.ok) throw new Error(result.error?.message || "The local project service is unavailable.")
  return result.data as T
}

async function request<T>(projectId: string, operation: string, args: unknown): Promise<T> {
  const desktop = window.rxncanvasDesktop
  if (desktop?.projectRequest) return await desktop.projectRequest({ projectId, operation, args }) as T
  return browserDocumentRequest<T>("request", { projectId, operation, args })
}

export function forgetStorageSession(id: string) {
  sessions.delete(id)
  creations.delete(id)
  if (!window.rxncanvasDesktop) void browserDocumentRequest("close", { projectId: id }).catch(() => {})
}

function projectFromInput(input: ProjectPackageSerializationInput) {
  return buildProjectPackage(input.project, input.files, input.canvases, { activeCanvasId: input.activeCanvasId, energySettings: input.energySettings })
}

async function ensureSession(input: ProjectPackageSerializationInput, desktop = window.rxncanvasDesktop): Promise<Session> {
  const id = input.project.id
  const existing = sessions.get(id)
  if (existing) return existing
  const pending = creations.get(id)
  if (pending) return pending
  const creation = (async () => {
    const empty = projectFromInput({ ...input, files: [] })
    const session: Session = { rows: {} as GraphRows, revision: 0, images: new Map(), sourcePositions: new Map(), imageNames: new Set() }
    const images = await prepareImages(empty, session)
    session.rows = graphRows(empty)
    session.imageNames = new Set(images.map(image => image.name))
    const payload = { projectId: id, changes: { tables: diffRows(undefined, session.rows), sources: [], images } }
    const opened = desktop?.createProject
      ? await desktop.createProject(payload)
      : await browserDocumentRequest<StorageOpenResult>("create", browserPayload(payload))
    if (opened.canceled) throw new Error("Project creation was canceled.")
    session.revision = opened.revision ?? 0
    if (!creations.has(id)) throw new Error("The project was closed while being created.")
    sessions.set(id, session)
    return session
  })()
  creations.set(id, creation)
  try { return await creation } finally { if (creations.get(id) === creation) creations.delete(id) }
}

export async function createStoredProject(input: ProjectPackageSerializationInput) {
  await ensureSession(input)
}

export async function restoreStoredProject(opened: StorageOpenResult): Promise<ProjectPackageOpenPayload> {
  if (opened.canceled) throw new Error("Opening was canceled.")
  if (opened.alreadyOpen && sessions.has(opened.projectId)) {
    return { ...opened, content: "" }
  }
  if (!opened.overview) throw new Error("The project overview is missing.")
  const decoded = decodeOverview(opened.overview, opened.projectId)
  const project = parseProjectPackage(JSON.stringify(decoded))
  if (!project) throw new Error("The project overview is invalid.")
  const rows = Object.fromEntries(GRAPH_TABLES.map(table => [table, table === "project" ? [opened.overview!.project] : opened.overview![table]])) as GraphRows
  const sourcePositions = new Map(opened.overview.sources.map(source => [source.id as string, source.position as number]))
  const imageNames = new Set(rows.annotations.flatMap(row => typeof row.image_file === "string" ? [row.image_file] : []))
  sessions.set(opened.projectId, { rows, revision: opened.revision ?? 0, images: new Map(), sourcePositions, imageNames })
  return { ...opened, content: stringifyProjectPackage(project) }
}

function browserPayload<T>(payload: T): T {
  return JSON.parse(JSON.stringify(payload, (_key, value) => value instanceof Uint8Array ? Array.from(value) : value))
}

async function prepareImages(project: RxnCanvasProjectPackage, session: Session) {
  const images = new Map<string, Uint8Array>()
  for (const canvas of project.canvases ?? []) for (const annotation of [...(canvas.annotations ?? []), ...(canvas.comparisonAnnotations ?? [])]) {
    if (annotation.type !== "image") continue
    if (!annotation.imageFile) {
      const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(annotation.dataUrl)
      if (!match) throw new Error("Unsupported project image.")
      const bytes = Uint8Array.from(atob(match[2]), character => character.charCodeAt(0))
      const digest = await crypto.subtle.digest("SHA-256", bytes)
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("")
      annotation.imageFile = `images/${hash}.${match[1].slice(6)}`
      annotation.imageMediaType = match[1]
      session.images.set(annotation.imageFile, bytes)
    }
    annotation.dataUrl = ""
    if (session.imageNames.has(annotation.imageFile)) continue
    let bytes = session.images.get(annotation.imageFile)
    if (!bytes && annotation.imageFile) {
      bytes = new Uint8Array(await request<Uint8Array | number[]>(project.project.id, "image", { name: annotation.imageFile }))
      session.images.set(annotation.imageFile, bytes)
    }
    if (bytes) images.set(annotation.imageFile, bytes)
  }
  return [...images].map(([name, bytes]) => ({ name, bytes }))
}

export async function saveStoredProject(input: ProjectPackageSerializationInput, defaultName: string, saveAs: boolean, automatic = false, desktop: RxnCanvasDesktopApi | undefined = window.rxncanvasDesktop): Promise<ProjectPackageSaveResult> {
  const session = await ensureSession(input, desktop)
  const project = projectFromInput(input)
  const images = await prepareImages(project, session)
  const rows = graphRows(project, session.rows)
  const sourcePositions = assignPositions(session.sourcePositions, project.files.map(file => file.id))
  const changes: DocumentChanges = {
    tables: diffRows(session.rows, rows),
    sources: project.files.map(file => {
      if (!/^sha256:[a-f0-9]{64}$/.test(file.checksum ?? "")) throw new Error(`The original file ${file.name} is unavailable. Reimport it before saving.`)
      return { id: file.id, position: sourcePositions.get(file.id)!, sha256: file.checksum!.slice(7) }
    }),
    images,
  }
  const payload = { projectId: input.project.id, defaultName, changes, revision: session.revision, saveAs }
  const result: StorageSaveResult = desktop
    ? automatic ? await desktop.autosaveProjectPackage!(payload) : await desktop.saveProjectPackage(payload)
    : await browserDocumentRequest<StorageSaveResult>("save", browserPayload(payload))
  if (result.applied) {
    session.rows = rows
    session.revision = result.revision!
    session.sourcePositions = sourcePositions
    session.imageNames = new Set(rows.annotations.flatMap(row => typeof row.image_file === "string" ? [row.image_file] : []))
  }
  if (result.error) throw Object.assign(new Error(result.error.message), { code: result.error.code })
  if (!result.canceled && !desktop) {
    const response = await fetch("/api/project/download?" + new URLSearchParams({ projectId: input.project.id }), { headers: { "x-rxncanvas-request": "1" } })
    if (!response.ok) throw new Error("The saved project could not be downloaded. Retry saving.")
    downloadData(defaultName, new Uint8Array(await response.arrayBuffer()), "application/vnd.sqlite3")
  }
  return { ...result, content: stringifyProjectPackage(project) }
}

export async function stageStoredSource(projectId: string, file: SourceFile & { storageToken?: string }, original?: Blob): Promise<SourceFile> {
  let token = file.storageToken
  let stored = file
  if (original) {
    const response = await fetch("/api/project/source?" + new URLSearchParams({ projectId }), {
      method: "POST", headers: { "content-type": "application/octet-stream", "x-rxncanvas-request": "1" }, body: original,
    })
    const result = await response.json()
    if (!response.ok || !result.ok) throw new Error(result.error?.message || "Could not store the original file.")
    token = result.data.token
    stored = { ...file, size: result.data.size, checksum: result.data.checksum, parseChecksum: result.data.checksum }
  }
  if (!token) throw new Error(`The original file ${file.name} was not stored.`)
  const rows = sourceRows(normalizeSourceFileForPersistence(stored)).rows
  const metadata = await request<{ size: number; checksum: string; storedPath: string }>(projectId, "stageRows", { token, rows })
  const { storageToken: _token, sourcePath: _path, ...clean } = stored
  return { ...clean, ...metadata, parseChecksum: metadata.checksum }
}

export async function loadSourceDetails(projectId: string, files: SourceFile[], parts: DetailPart[]): Promise<SourceFile[]> {
  if (!sessions.has(projectId)) return files
  const sources = files.filter(file => file.checksum && file.parse).map(file => ({ id: file.id, sha256: file.checksum!.slice(7) }))
  if (!sources.length) return files
  const details = await request<DetailRows>(projectId, "details", { sources, parts })
  return files.map(file => {
    if (!file.parse) return file
    const atoms = new Map(details.atoms ?? []).get(file.id)
    const modes = new Map(details.modes ?? []).get(file.id)
    const displacements = new Map(details.displacements ?? []).get(file.id)
    const hydrate = (preview: typeof file.parse.coordinatePreview) => {
      if (!preview || preview.structureIndex === undefined) return preview
      const index = preview.structureIndex
      return {
        ...preview,
        ...(atoms ? { atoms: atoms.filter(row => row[0] === index).map(row => ({ element: row[2] as string, x: row[3] as number, y: row[4] as number, z: row[5] as number })) } : {}),
        ...(modes ? { vibrationModes: modes.filter(row => row[0] === index).map(row => ({
          modeId: row[2] as string, modeIndex: row[3] as number, frequencyCm1: row[4] as number, kind: row[5] as "imaginary" | "real" | "unknown",
          reducedMassAmu: row[6] as number | null, forceConstant: row[7] as number | null, irIntensityKmMol: row[8] as number | null, ramanActivity: row[9] as number | null,
          source: row[10] as "cclib" | "rxncanvas-text",
          displacements: (displacements ?? []).filter(d => d[0] === index && d[1] === row[1]).map(d => ({ atomIndex: d[2] as number, dx: d[3] as number, dy: d[4] as number, dz: d[5] as number })),
        })) } : {}),
      }
    }
    return { ...file, parse: { ...file.parse, coordinatePreview: hydrate(file.parse.coordinatePreview), candidates: file.parse.candidates.map(candidate => ({ ...candidate, coordinatePreview: hydrate(candidate.coordinatePreview) })) } }
  })
}

export async function loadProjectImage(projectId: string, name: string, mediaType: string): Promise<string> {
  const session = sessions.get(projectId)
  if (!session) throw new Error("The project is no longer open.")
  let bytes = session.images.get(name)
  if (!bytes) {
    bytes = new Uint8Array(await request<Uint8Array | number[]>(projectId, "image", { name }))
    session.images.set(name, bytes)
  }
  let binary = ""
  for (let start = 0; start < bytes.length; start += 8192) binary += String.fromCharCode(...bytes.subarray(start, start + 8192))
  return `data:${mediaType};base64,${btoa(binary)}`
}

export async function auditStoredProject(projectId: string, canceled: () => boolean): Promise<ProjectValidationPayload["issues"]> {
  if (!sessions.has(projectId)) return []
  while (!canceled() && sessions.has(projectId)) {
    // One file per request lets saves, detail reads and closing interrupt the audit.
    const result = await request<{ done: boolean; issues: ProjectValidationPayload["issues"] }>(projectId, "audit", {})
    if (result.done) return result.issues
  }
  return []
}
