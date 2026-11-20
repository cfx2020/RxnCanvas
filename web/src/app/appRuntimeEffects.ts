import type {
  ProjectSummary,
  RxnCanvasProjectCanvas,
  SourceFile,
} from "../domain/projectPackages"
import type { SourceParseResult } from "../domain/sourceParseTypes"
import type { ReportExportFormat } from "../domain/reportExports"
import type { StructurePerceptionInput, StructurePerceptionResponse } from "../domain/structurePerception"
import { saveBrowserProject } from "./browserProjectDocuments"
import {
  engineStatusFailure,
  type DesktopEngineStatus,
} from "./desktopRuntime"
import { getBrowserEngineStatus } from "./browserEngine"
import type {
  DesktopPreferences,
  SourceOpenerApps,
  SourceOpenerProfile,
} from "./desktopPreferences"
import type {
  DesktopImportSourceFilesPayload,
  DesktopImportSourceFilesResponse,
  DesktopImportRegistrationPayload,
  DesktopImportRegistrationResponse,
  DesktopSourceFile,
} from "./importRegistration"
import {
  projectPackageOpenRuntimeTransition,
  serializeProjectPackage,
  type ProjectValidationPayload,
} from "./projectPackageWorkflow"

export type RxnCanvasDesktopApi = {
  platform: string
  chooseFiles: () => Promise<{ canceled: boolean; files: DesktopSourceFile[] }>
  getEngineStatus: () => Promise<DesktopEngineStatus>
  perceiveStructure?: (payload: StructurePerceptionInput) => Promise<StructurePerceptionResponse>
  importSourceFiles?: (payload: DesktopImportSourceFilesPayload) => Promise<DesktopImportSourceFilesResponse>
  showImportIssues?: (payload: {
    title: string
    entries: Array<{
      fileName: string
      code: string
      message: string
    }>
  }) => Promise<{ ok: boolean; shown?: boolean }>
  filePathForFile?: (file: File) => string
  registerImportCandidates?: (payload: DesktopImportRegistrationPayload) => Promise<DesktopImportRegistrationResponse>
  parseSourcePreview?: (payload: {
    projectId?: string
    name: string
    size?: number
    preview?: string
    storedPath?: string
    sourcePath?: string
  }) => Promise<{
    ok: boolean
    data?: {
      parse?: SourceParseResult | null
      size?: number
      checksum?: string
      parseChecksum?: string
    }
    error?: { code: string; message: string }
  }>
  inspectProjectSourceFiles?: (payload: {
    projectId: string
    projectDirectory?: string | null
    files: Array<{ id: string; storedPath: string }>
  }) => Promise<{
    ok: boolean
    data?: {
      files: Array<{
        id: string
        storedPath: string
        size?: number
        checksum?: string
        error?: string
      }>
    }
    error?: { code: string; message: string }
  }>
  saveReportArtifact: (payload: {
    defaultName: string
    mimeType: string
    encoding: "utf8" | "base64"
    content: string
  }) => Promise<{ canceled: boolean; filePath?: string }>
  createProject?: (payload: {
    projectLabel: string
    defaultName: string
    content: string
  }) => Promise<ProjectPackageSaveResult>
  openProjectPackage: () => Promise<ProjectPackageOpenResult>
  getStartupProjectContent?: () => Promise<ProjectPackageOpenResult>
  saveProjectPackage: (payload: { defaultName: string; content: string; saveAs?: boolean }) => Promise<ProjectPackageSaveResult>
  autosaveProjectPackage?: (payload: { defaultName: string; content: string }) => Promise<ProjectPackageSaveResult>
  setActiveProject?: (payload: {
    projectId: string
    projectDirectory?: string | null
  }) => Promise<{ ok: boolean; projectDirectory?: string | null }>
  forgetProject?: (payload: {
    projectId: string
    projectDirectory?: string | null
  }) => Promise<{ ok: boolean; projectDirectory?: string | null; error?: string }>
  openSourceFile?: (payload: {
    projectId?: string
    storedPath?: string
    sourcePath?: string
    name?: string
    sourceKind?: string
    parserId?: string | null
  }) => Promise<{ ok: boolean; filePath?: string; appPath?: string; profile?: SourceOpenerProfile; canceled?: boolean; error?: string }>
  getPreferences?: () => Promise<{ ok: boolean; preferences?: DesktopPreferences; error?: string }>
  getSourceOpenerApps?: () => Promise<SourceOpenerApps>
  setPreferences?: (patch: Partial<DesktopPreferences>) => Promise<{ ok: boolean; preferences?: DesktopPreferences; error?: string }>
  chooseExternalApp?: (payload: { profile: SourceOpenerProfile }) => Promise<{
    canceled: boolean
    appPath?: string
    label?: string
    preferences?: DesktopPreferences
  }>
  readChemicalClipboard?: () => Promise<{
    ok: boolean
    formats: string[]
    text?: string
    html?: string
    payloads?: Array<{ format: string; text: string }>
    error?: string
  }>
  writeChemicalClipboard?: (payload: {
    cdxml?: string
    cdx?: string
    molfile?: string
    ket?: string
    text?: string
  }) => Promise<{
    ok: boolean
    formats: string[]
    error?: string
  }>
  setDocumentEdited?: (edited: boolean) => void
  confirmClose?: (approved: boolean) => Promise<void>
  onRequestClose?: (callback: () => void) => () => void
  onMenuSaveProjectAs?: (callback: () => void) => () => void
  getWindowState?: () => Promise<{ isFullScreen: boolean; isMaximized: boolean }>
  onWindowStateChanged?: (callback: (state: { isFullScreen: boolean; isMaximized: boolean }) => void) => () => void
  onPreferencesChanged?: (callback: (preferences: DesktopPreferences) => void) => () => void
  onMenuImportFiles: (callback: () => void) => () => void
  onMenuOpenProject: (callback: () => void) => () => void
  onMenuSaveProject: (callback: () => void) => () => void
  onMenuExport: (callback: (format: ReportExportFormat) => void) => () => void
  onOpenProjectContent: (callback: (payload: ProjectPackageOpenPayload) => void) => () => void
}

declare global {
  interface Window {
    rxncanvasDesktop?: RxnCanvasDesktopApi
  }
}

export type ProjectPackageSaveResult = {
  canceled: boolean
  filePath?: string | null
  projectDirectory?: string | null
  content?: string
  validation?: ProjectValidationPayload | null
}

export type ProjectPackageOpenPayload = {
  alreadyOpen?: boolean
  content: string
  filePath?: string | null
  projectDirectory?: string | null
  validation?: ProjectValidationPayload | null
  source?: string
}

export type ProjectPackageOpenResult = {
  alreadyOpen?: boolean
  canceled: boolean
  content?: string
  projectContents?: ProjectPackageOpenPayload[]
  filePath?: string | null
  projectDirectory?: string | null
  validation?: ProjectValidationPayload | null
  source?: string
}

export type RestoreProjectPackageOptions = {
  filePath?: string | null
  alreadyOpen?: boolean
  projectDirectory?: string | null
}

export type RestoreProjectPackageHandler = (
  content: string,
  validation?: ProjectValidationPayload | null,
  options?: RestoreProjectPackageOptions,
) => void

export type RestoreStartupProjectPackagesHandler = (
  payloads: ProjectPackageOpenPayload[],
) => void

const pendingStartupProjectRequests = new WeakMap<
  RxnCanvasDesktopApi,
  Promise<ProjectPackageOpenResult>
>()

function startupProjectRequest(
  desktopApi: RxnCanvasDesktopApi,
): Promise<ProjectPackageOpenResult> {
  const pendingRequest = pendingStartupProjectRequests.get(desktopApi)
  if (pendingRequest) return pendingRequest

  const request = desktopApi.getStartupProjectContent!()
  pendingStartupProjectRequests.set(desktopApi, request)
  const clearRequest = () => {
    if (pendingStartupProjectRequests.get(desktopApi) === request) {
      pendingStartupProjectRequests.delete(desktopApi)
    }
  }
  void request.then(clearRequest, clearRequest)
  return request
}

export async function openProjectPackageFromRuntime({
  desktopApi,
  projectInput,
  restoreProjectPackage,
}: {
  desktopApi: RxnCanvasDesktopApi | undefined
  projectInput: HTMLInputElement | null
  restoreProjectPackage: RestoreProjectPackageHandler
}): Promise<void> {
  const transition = projectPackageOpenRuntimeTransition(Boolean(desktopApi?.openProjectPackage))
  if (transition.shouldOpenBrowserPicker) {
    projectInput?.click()
    return
  }
  const result = await desktopApi?.openProjectPackage()
  if (!result || result.canceled || !result.content) return
  restoreProjectPackage(result.content, result.validation, {
    projectDirectory: result.projectDirectory,
    filePath: result.filePath,
    alreadyOpen: result.alreadyOpen,
  })
}

export async function saveProjectPackageToRuntime({
  desktopApi,
  project,
  files,
  canvases,
  activeCanvasId,
  setProjectValidation,
  energySettings,
  saveAs = false,
}: {
  desktopApi: RxnCanvasDesktopApi | undefined
  project: ProjectSummary
  files: SourceFile[]
  canvases: RxnCanvasProjectCanvas[]
  activeCanvasId: string
  energySettings?: import("../domain/projectPackages").ProjectEnergySettings
  saveAs?: boolean
  setProjectValidation: (validation: ProjectValidationPayload | null) => void
}): Promise<ProjectPackageSaveResult | null> {
  const desktopSaveAvailable = Boolean(desktopApi?.saveProjectPackage)
  const { content, defaultName } = serializeProjectPackage({
    project,
    files,
    canvases,
    activeCanvasId,
    energySettings,
  }, desktopSaveAvailable ? "desktop" : "browser")
  if (desktopSaveAvailable) {
    const result = await desktopApi?.saveProjectPackage({
      defaultName,
      content,
      saveAs,
    })
    if (result && !result.canceled) setProjectValidation(result.validation ?? null)
    return result ?? null
  }
  const result = await saveBrowserProject(content, defaultName)
  setProjectValidation(null)
  return result
}

export async function autosaveProjectPackageToRuntime({
  desktopApi,
  project,
  files,
  canvases,
  activeCanvasId,
  energySettings,
  setProjectValidation,
}: {
  desktopApi: RxnCanvasDesktopApi | undefined
  project: ProjectSummary
  files: SourceFile[]
  canvases: RxnCanvasProjectCanvas[]
  activeCanvasId: string
  energySettings?: import("../domain/projectPackages").ProjectEnergySettings
  setProjectValidation: (validation: ProjectValidationPayload | null) => void
}): Promise<ProjectPackageSaveResult | null> {
  if (!desktopApi?.autosaveProjectPackage) return null
  const { content, defaultName } = serializeProjectPackage({
    project,
    files,
    canvases,
    activeCanvasId,
    energySettings,
  }, "desktop")
  const result = await desktopApi.autosaveProjectPackage({ defaultName, content })
  if (!result.canceled) setProjectValidation(result.validation ?? null)
  return result
}

export function subscribeProjectPackageRuntimeMenus({
  desktopApi,
  openProjectPackage,
  saveProjectPackage,
  saveProjectAs,
  restoreProjectPackage,
}: {
  desktopApi: RxnCanvasDesktopApi | undefined
  openProjectPackage: () => void
  saveProjectPackage: () => void
  saveProjectAs?: () => void
  restoreProjectPackage: RestoreProjectPackageHandler
}): () => void {
  const disposers = [
    desktopApi?.onMenuOpenProject?.(openProjectPackage),
    desktopApi?.onMenuSaveProject?.(saveProjectPackage),
    saveProjectAs ? desktopApi?.onMenuSaveProjectAs?.(saveProjectAs) : undefined,
    desktopApi?.onOpenProjectContent?.((payload) => {
      restoreProjectPackage(payload.content, payload.validation, {
        projectDirectory: payload.projectDirectory,
        filePath: payload.filePath,
        alreadyOpen: payload.alreadyOpen,
      })
    }),
  ].filter((dispose): dispose is () => void => typeof dispose === "function")
  return () => {
    disposers.forEach((dispose) => dispose())
  }
}

export function restoreStartupProjectFromRuntime({
  desktopApi,
  restoreProjectPackages,
  onSettled,
}: {
  desktopApi: RxnCanvasDesktopApi | undefined
  restoreProjectPackages: RestoreStartupProjectPackagesHandler
  onSettled?: () => void
}): () => void {
  let canceled = false
  const settle = () => {
    if (!canceled) onSettled?.()
  }
  if (!desktopApi?.getStartupProjectContent) return () => {
    canceled = true
  }

  void startupProjectRequest(desktopApi).then((result) => {
    if (canceled || !result || result.canceled) return
    const payloads = result.content
      ? [result as ProjectPackageOpenPayload]
      : Array.isArray(result.projectContents)
        ? result.projectContents
        : []
    restoreProjectPackages(payloads.filter((payload) => payload?.content))
  }).catch(() => {
    // The main process prunes unavailable recent files.
  }).finally(() => {
    settle()
  })

  return () => {
    canceled = true
  }
}

export function setActiveProjectInRuntime({
  desktopApi,
  projectId,
  projectDirectory,
}: {
  desktopApi: RxnCanvasDesktopApi | undefined
  projectId: string
  projectDirectory?: string | null
}): void {
  if (!desktopApi?.setActiveProject || !projectId) return
  void desktopApi.setActiveProject({ projectId, projectDirectory }).catch(() => {
    // Recent-list persistence does not change the open document.
  })
}

export async function forgetProjectInRuntime({
  desktopApi,
  projectId,
  projectDirectory,
  retryDelaysMs = [120, 300],
}: {
  desktopApi: RxnCanvasDesktopApi | undefined
  projectId: string
  projectDirectory?: string | null
  retryDelaysMs?: number[]
}): Promise<boolean> {
  if (!desktopApi?.forgetProject || !projectId) return true
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    try {
      const result = await desktopApi.forgetProject({ projectId, projectDirectory })
      if (result.ok) return true
    } catch {
      // Retry below. The final failure is reported to the caller as false.
    }
    if (attempt < retryDelaysMs.length) {
      await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]))
    }
  }
  return false
}

export function watchDesktopEngineStatus({
  desktopApi,
  setEngineStatus,
}: {
  desktopApi: RxnCanvasDesktopApi | undefined
  setEngineStatus: (status: DesktopEngineStatus | null) => void
}): () => void {
  let canceled = false
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  setEngineStatus(null)
  const checkStatus = async () => {
    let status: DesktopEngineStatus
    try {
      status = await (desktopApi?.getEngineStatus ? desktopApi.getEngineStatus() : getBrowserEngineStatus())
    } catch (error) {
      status = engineStatusFailure(error)
    }
    if (canceled) return
    setEngineStatus(status)
    if (!status.ok) retryTimer = setTimeout(checkStatus, 5000)
  }
  void checkStatus()

  return () => {
    canceled = true
    clearTimeout(retryTimer)
  }
}
