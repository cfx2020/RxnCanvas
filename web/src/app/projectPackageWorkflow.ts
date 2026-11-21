import {
  buildProjectPackage,
  parseProjectPackage,
  safeProjectFileStem,
  stringifyProjectPackage,
  type ProjectSummary,
  type ProjectEnergySettings,
  type RxnCanvasProjectCanvas,
  type SourceFile,
} from "../domain/projectPackages"
import {
  projectWorkspaceFromPackage,
  saveAndActivateProjectWorkspaceTransition,
  type ProjectWorkspaceSnapshot,
  type ProjectWorkspaceTransition,
} from "./projectWorkspace"

export type ProjectValidationPayload = {
  valid: boolean
  summary: Record<string, unknown>
  issues: ProjectValidationIssue[]
}

export type ProjectValidationIssue = {
  severity: "error" | "warning"
  code: string
  message: string
}

export type ProjectPackageRuntime = "desktop" | "browser"

export type ProjectPackageSerializationInput = {
  project: ProjectSummary
  files: SourceFile[]
  canvases: RxnCanvasProjectCanvas[]
  activeCanvasId: string
  energySettings?: ProjectEnergySettings
}

export type SerializedProjectPackage = {
  defaultName: string
  content: string
}

export type ProjectPackageOpenRuntimeTransition = {
  shouldOpenDesktop: boolean
  shouldOpenBrowserPicker: boolean
}

export type ProjectPackageRestoreResult =
  | {
      ok: true
      project: ProjectSummary
      snapshot: ProjectWorkspaceSnapshot
      validation: ProjectValidationPayload | null
    }
  | {
      ok: false
      validation: ProjectValidationPayload
    }

export type ProjectPackageRestoreTransition =
  | ({
      ok: true
      projects: ProjectSummary[]
      validation: ProjectValidationPayload | null
    } & ProjectWorkspaceTransition)
  | {
      ok: false
      validation: ProjectValidationPayload
    }

export function serializeProjectPackage(
  input: ProjectPackageSerializationInput,
  runtime: ProjectPackageRuntime,
): SerializedProjectPackage {
  const projectPackage = buildProjectPackage(
    input.project,
    input.files,
    input.canvases,
    { activeCanvasId: input.activeCanvasId, energySettings: input.energySettings },
  )
  return {
    defaultName: projectPackageDefaultName(input.project.label, runtime),
    content: `${stringifyProjectPackage(projectPackage)}\n`,
  }
}

export function projectPackageDefaultName(projectLabel: string, _runtime: ProjectPackageRuntime): string {
  return `${safeProjectFileStem(projectLabel)}.rxncanvas`
}

export function projectPackageOpenRuntimeTransition(hasDesktopOpen: boolean): ProjectPackageOpenRuntimeTransition {
  return {
    shouldOpenDesktop: hasDesktopOpen,
    shouldOpenBrowserPicker: !hasDesktopOpen,
  }
}

export function projectPackageRestoreFromContent(
  content: string,
  validation?: ProjectValidationPayload | null,
): ProjectPackageRestoreResult {
  const projectPackage = parseProjectPackage(content)
  if (!projectPackage) {
    return {
      ok: false,
      validation: validation ?? invalidProjectPackageValidation(),
    }
  }

  return {
    ok: true,
    project: { ...projectPackage.project, meta: "open" },
    snapshot: projectWorkspaceFromPackage(projectPackage),
    validation: validation ?? null,
  }
}

export function projectPackageRestoreTransitionFromContent({
  content,
  validation,
  projects,
  workspaces,
  activeProjectId,
  currentSnapshot,
}: {
  content: string
  validation?: ProjectValidationPayload | null
  projects: ProjectSummary[]
  workspaces: Record<string, ProjectWorkspaceSnapshot>
  activeProjectId: string
  currentSnapshot: ProjectWorkspaceSnapshot
}): ProjectPackageRestoreTransition {
  const restoredProject = projectPackageRestoreFromContent(content, validation)
  if (!restoredProject.ok) {
    return {
      ok: false,
      validation: restoredProject.validation,
    }
  }

  const transition = saveAndActivateProjectWorkspaceTransition({
    workspaces,
    activeProjectId,
    targetProjectId: restoredProject.project.id,
    currentSnapshot,
    targetSnapshot: restoredProject.snapshot,
  })

  return {
    ok: true,
    projects: [
      restoredProject.project,
      ...projects.filter((project) => project.id !== restoredProject.project.id),
    ],
    validation: restoredProject.validation,
    ...transition,
  }
}

export function invalidProjectPackageValidation(): ProjectValidationPayload {
  return {
    valid: false,
    summary: {},
    issues: [{
      severity: "error",
      code: "invalid_project_package",
      message: "The selected file is not a readable RxnCanvas project package.",
    }],
  }
}
