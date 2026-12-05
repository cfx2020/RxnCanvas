import { normalizeSourceFileForPersistence, type SourceFile } from "../domain/projectPackages"
import type { ProjectPackageSerializationInput } from "./projectPackageWorkflow"

const sourceKeys = new WeakMap<SourceFile, string>()
const arrayKeys = new WeakMap<object, string>()

export function projectDocumentState(input: ProjectPackageSerializationInput) {
  return {
    project: { id: input.project.id, label: input.project.label },
    files: input.files.map(sourceDocumentKey),
    canvases: input.canvases.map((canvas) => ({
      id: canvas.id,
      label: canvas.label,
      nodes: arrayKey(canvas.nodes),
      edges: arrayKey(canvas.edges),
      barriers: arrayKey(canvas.barriers),
      annotations: annotationDocumentKey(canvas.annotations),
      comparisonAnnotations: annotationDocumentKey(canvas.comparisonAnnotations),
    })),
    energySettings: JSON.stringify(input.energySettings ?? { baselineNodeId: null, energySource: "solution" }),
  }
}

export type ProjectDocumentState = ReturnType<typeof projectDocumentState>
type CanvasDocumentState = ProjectDocumentState["canvases"][number]

export function sameProjectDocumentState(current: ProjectDocumentState, saved: ProjectDocumentState | undefined): boolean {
  return saved !== undefined
    && sameSharedDocumentState(current, saved)
    && current.canvases.length === saved.canvases.length
    && current.canvases.every((canvas, index) => sameCanvasDocumentState(canvas, saved.canvases[index]))
}

export function unsavedCanvasIds(current: ProjectDocumentState, saved: ProjectDocumentState | undefined): string[] {
  if (!saved || !sameSharedDocumentState(current, saved)) return current.canvases.map((canvas) => canvas.id)
  const savedCanvases = new Map(saved.canvases.map((canvas) => [canvas.id, canvas]))
  return current.canvases.filter((canvas) => !sameCanvasDocumentState(canvas, savedCanvases.get(canvas.id))).map((canvas) => canvas.id)
}

function sameSharedDocumentState(current: ProjectDocumentState, saved: ProjectDocumentState): boolean {
  return current.project.id === saved.project.id
    && current.project.label === saved.project.label
    && current.energySettings === saved.energySettings
    && current.files.length === saved.files.length
    && current.files.every((file, index) => file === saved.files[index])
}

function sameCanvasDocumentState(current: CanvasDocumentState, saved: CanvasDocumentState | undefined): boolean {
  return saved !== undefined
    && current.id === saved.id && current.label === saved.label
    && current.nodes === saved.nodes && current.edges === saved.edges
    && current.barriers === saved.barriers && current.annotations === saved.annotations
    && current.comparisonAnnotations === saved.comparisonAnnotations
}

const emptyAnnotations: never[] = []

function annotationDocumentKey(annotations: ProjectPackageSerializationInput["canvases"][number]["annotations"]): string {
  return documentJson((annotations ?? emptyAnnotations).map(annotation => annotation.type === "image" && annotation.imageFile ? { ...annotation, dataUrl: "" } : annotation))
}

function arrayKey(value: object): string {
  let key = arrayKeys.get(value)
  if (key === undefined) {
    key = documentJson(value)
    arrayKeys.set(value, key)
  }
  return key
}

function documentJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item)
}

function sourceDocumentKey(file: SourceFile): string {
  let key = sourceKeys.get(file)
  if (key === undefined) {
    if (file.checksum) {
      key = JSON.stringify({ id: file.id, name: file.name, kind: file.kind, size: file.size, status: file.status, checksum: file.checksum, parseChecksum: file.parseChecksum })
      sourceKeys.set(file, key)
      return key
    }
    const { sourcePath: _sourcePath, storedPath: _storedPath, ...content } = normalizeSourceFileForPersistence(file)
    key = JSON.stringify(content)
    sourceKeys.set(file, key)
  }
  return key
}

export function sourceFilesWithSavedMetadata(files: SourceFile[], savedFiles: SourceFile[], submittedFiles: SourceFile[]): SourceFile[] {
  const saved = new Map(savedFiles.map((file) => [file.id, file]))
  const submitted = new Map(submittedFiles.map((file) => [file.id, file]))
  let changed = false
  const result = files.map((file) => {
    const next = saved.get(file.id)
    const previous = submitted.get(file.id)
    if (!next || !previous || sourceDocumentKey(file) !== sourceDocumentKey(previous)) return file
    if (file.storedPath === next.storedPath && file.sourcePath === next.sourcePath
      && ((file.size === next.size && file.preview === next.preview && file.checksum === next.checksum
        && file.parseChecksum === (file.parseChecksum ?? next.parseChecksum))
        || sourceDocumentKey(file) === sourceDocumentKey(next))) return file
    changed = true
    return {
      ...file,
      size: next.size,
      preview: next.preview,
      sourcePath: next.sourcePath,
      storedPath: next.storedPath,
      checksum: next.checksum,
      parseChecksum: file.parseChecksum ?? next.parseChecksum,
    }
  })
  return changed ? result : files
}
