import { Button } from "@/components/ui/button"
import { useProjectSaving, type ProjectSaveInput } from "./useProjectSaving"
import { sourceFilesWithSavedMetadata } from "./projectDocumentState"
import { openBrowserProjectArchive } from "./browserProjectDocuments"
import { createStoredProject, stageStoredSource, loadSourceDetails, loadProjectImage, auditStoredProject } from "./projectStorage"
import { UnsavedChangesDialog } from "./UnsavedChangesDialog"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { PositionedMenu, PositionedMenuItem } from "@/components/ui/dropdown-menu"
import { ProjectWelcome } from "./ProjectWelcome"
import { ProjectValidationNotice } from "./ProjectValidationNotice"
import { CanvasTabBar } from "./CanvasTabBar"
import { useCanvasViews } from "./useCanvasViews"
import { useCanvasPreview } from "./useCanvasPreview"
import {
  useCallback,
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react"
import { PanelLeft, PanelRight, X } from "lucide-react"
import {
  defaultReportExportOptions,
  type ReportExportFormat,
} from "../domain/reportExports"
import {
  normalizeSourceFileForPersistence,
  parseProjectPackage,
  type CanvasAnnotation,
  type CanvasViewport,
	  type FlowBarrier,
	  type FlowEdge,
	  type FlowNode,
	  type ManualStructurePayload,
	  type Point,
  type ProjectSummary,
  type SourceFile,
} from "../domain/projectPackages"
import type { ParsedEnergyUnit, SourceParseResult } from "../domain/sourceParseTypes"
import {
  autoLayoutFlowNodes,
  clamp,
  defaultCanvasViewportForSize,
  fallbackCanvasSize,
  fitViewportToNodesForSize,
  flowNodeSize,
  maxCanvasZoom,
  minCanvasZoom,
  pannedViewportFromDrag,
  resizedNodeSize,
  worldPointFromClientPoint,
} from "./canvasGeometry"
import type { BarrierRelativeEnergyLookup } from "./canvasDrawing"
import {
  applyNodeSize,
  canvasBarrierSelectionTransition,
  canvasEdgeSelectionTransition,
  canvasNodeSelectionTransition,
  deleteCanvasSelection,
  hasCanvasSelection as selectionHasItems,
  keyboardConnectionSourceTransition,
  lastSelectedId,
  nodeSizeChanged,
  type CanvasDragState,
  type CanvasSelectionIds,
} from "./canvasEditState"
import {
  copyCanvasSelection as copyCanvasSelectionPayload,
  pasteCanvasClipboard as pasteCanvasClipboardPayload,
  selectAllCanvasItems as selectAllCanvasGraphItems,
  type CanvasClipboardPayload,
} from "./canvasClipboardState"
import {
  defaultProjectEnergySettings,
  energyTableNodeSelectionTransition,
  energyTableRows,
  nodeCoefficient,
  relativeEnergyZeroNode,
  relativeEnergyZeroSelectionTransition,
  type EnergyDisplayOptions,
} from "./energyDisplay"
import {
  browserImportSourceFilesFromFiles,
  canvasRawFileDropImportTransition,
  pendingImportProjectTransition,
  projectWorkspaceImportApplyTransition,
  rebasePreparedProjectWorkspaceImport,
  reconcileProjectWorkspaceSourceNodes,
  type CandidateReviewState,
  type ImportSourceFile,
  type PreparedProjectWorkspaceImport,
  type StageSourceFilesOptions,
} from "./importRegistration"
import {
  nodeSourceDetailsSelection,
  selectSourceFileTransition,
  sourceFileDisplayGroupKey,
  sourceFileLooksLikeSolutionLog,
} from "./fileDisplay"
import {
  canvasEditSnapshot,
  activeCanvasSnapshot,
  cloneCanvasAnnotations,
  emptyProjectWorkspace,
  projectWorkspaceSnapshot,
  type CanvasEditSnapshot,
  type ProjectWorkspaceSnapshot,
} from "./projectWorkspace"
import {
  canvasTabSnapshotFromState,
  canvasTabsFromProjectCanvases,
  closeCanvasTabState,
  createCanvasTabState,
  deleteCanvasTabState,
  projectCanvasesFromCanvasTabs,
  renameCanvasTabState,
  switchCanvasTabState,
  type CanvasTabSnapshot,
  type CanvasTabState,
} from "./projectCanvasState"
import {
  CanvasSurface,
  MiniMap,
  canvasSizeFromElement,
  type BarrierDraft,
  type CanvasContextMenuRequest,
  type CanvasRawFileDrop,
  type CanvasTool,
  type ConnectionDraft,
  type GraphSelectionMode,
} from "./CanvasWorkspace"
import {
  CandidateReviewSheet,
  InspectorPanel,
  StructurePreviewDialog,
  sourceCoordinatePreview,
  sourceFileForNode,
  type CanvasRightTab,
  type ComparisonRightTab,
  type InspectorMode,
} from "./InspectorPanels"
import { type DesktopEngineStatus } from "./desktopRuntime"
import { Molecule2DEditorDialog } from "./Molecule2DEditorDialog"
import {
  projectPackageRestoreTransitionFromContent,
  type ProjectPackageRestoreTransition,
  type ProjectValidationPayload,
} from "./projectPackageWorkflow"
import { ProjectRail, type FileSelectionOptions } from "./ProjectRail"
import { EnergyTableView, ExportDock } from "./ReportPanels"
import { SettingsPanel } from "./SettingsPanel"
import {
  defaultDesktopPreferences,
  effectiveThemeFromAppearance,
  normalizeDesktopPreferences,
  type AppearancePreference,
  type DesktopPreferences,
  type SourceOpenerProfile,
  type SourceOpenerApps,
} from "./desktopPreferences"
import {
  clipboardMayContainImage,
  createCanvasAnnotationId,
  imageAnnotationFromFile,
  imageFilesFromClipboardData,
  imageFilesFromSystemClipboard,
  isCanvasImageFile,
  isEditablePasteTarget,
} from "./canvasAnnotations"
import {
  insertAnnotationsIntoCanvases,
  withAppendedAnnotations,
  type AnnotationInsertTarget,
  type AnnotationLayer,
} from "./annotationInsertTargets"
import { appendCanvasEditHistory } from "./canvasEditHistory"
import type { ComparisonToolbarActions, ComparisonToolbarState } from "./pathComparison/PathComparison"
import { WorkbenchToolbar } from "./WorkbenchToolbar"
import { CommandPalette, type WorkbenchCommand } from "./CommandPalette"
import { loadWorkbenchLayoutPreference, saveWorkbenchLayoutPreference } from "./workbenchLayoutPreferences"
import { sourceFileGroupIds } from "./fileDisplay"
import {
  clampToolbarPlacement,
  defaultFloatingToolbarPlacement,
  resolveToolbarDropPlacement,
  type ToolbarMetrics,
  type ToolbarPlacement,
} from "./toolbarPlacement"
import type { SurfaceSize } from "./canvasGeometry"
import {
  applyCanvasSelectionState,
  applyImportedWorkspaceSnapshotState,
  applyProjectTransitionState,
  applyProjectWorkspaceSnapshotState,
  type ProjectTransitionApplication,
} from "./appStateAppliers"
import {
  forgetProjectInRuntime,
  openProjectPackageFromRuntime,
  restoreStartupProjectFromRuntime,
  setActiveProjectInRuntime,
  subscribeProjectPackageRuntimeMenus,
  type RestoreProjectPackageOptions,
  type RestoreStartupProjectPackagesHandler,
  watchDesktopEngineStatus,
} from "./appRuntimeEffects"
import {
  applyCanvasSelectionTransitionState,
  applyNodeSourceDetailsSelectionState,
  applySourceFileSelectionState,
} from "./appSelectionAppliers"
import {
  subscribeCanvasWheel,
  subscribeConnectionDraftPointer,
} from "./appCanvasEffects"
import { connectionSnapRadiusPx } from "./canvasConnectionMagnetism"
import { exportSelectedReportFormats } from "./appReportExport"
import { createProjectAction, deleteProjectAction, openProjectAction } from "./appProjectActions"
import { handleCanvasKeyboardEvent } from "./appCanvasKeyboardActions"
import {
  clearCanvasEditHistoryState,
  clearCanvasSelectionAction,
  deleteCanvasSelectionAction,
  nudgeSelectedNodesAction,
  pushCanvasEditHistoryState,
  redoCanvasEditAction,
	  undoCanvasEditAction,
	  updateNodeCoefficientAction,
	  updateNodeManualStructureAction,
	  type CanvasEditHistorySetters,
	} from "./appCanvasEditActions"
import {
  completeConnectionToNodeAction,
  createConnectionEdgeAction,
  endCanvasPointerAction,
  finishConnectionDraftAtClientPointAction,
  handleCanvasPointerDownAction,
  handleNodePointerDownAction,
  handlePointerMoveAction,
  startBarrierAnnotationAction,
  startConnectionAction,
} from "./appCanvasPointerActions"
import {
  deferredImportPlaceholder,
  handleCanvasProjectFileDropAction,
  importDesktopFilesAction,
  importFilesForProjectAction,
  openImportPickerAction,
  registerCandidateReviewAction,
  reviewCandidatesForFileAction,
  stageCurrentProjectSourceFilesAction,
  stageSourceFilesForProjectAction,
  toggleCandidateReviewSelectionAction,
} from "./appImportActions"
import {
  accumulatedDesktopImportFiles,
  createAnimationFrameBatcher,
  desktopImportFilesWithProjectTargets,
  desktopImportFileWithReplacementIdentity,
  parsedImportSourceFiles,
  desktopSourceFilePathForRawFile,
  type AnimationFrameBatcher,
} from "./importParseJobs"


function defaultCanvasViewport(canvas: HTMLDivElement | null): CanvasViewport {
  return defaultCanvasViewportForSize(canvasSizeFromElement(canvas, fallbackCanvasSize))
}

function fitViewportToNodes(nodes: FlowNode[], canvas: HTMLDivElement | null): CanvasViewport {
  return fitViewportToNodesForSize(nodes, canvasSizeFromElement(canvas, fallbackCanvasSize))
}

const energyUnitStorageKey = "rxncanvas-energy-output-unit"
const abbreviateGroupsStorageKey = "rxncanvas-abbreviate-groups"
const energyDecimalPlacesStorageKey = "rxncanvas-energy-decimal-places"
const projectRailWidthStorageKey = "rxncanvas-project-rail-width"
const rightSidebarWidthStorageKey = "rxncanvas-right-sidebar-width"
const projectRailMinWidth = 196
const projectRailDefaultWidth = 228
const projectRailMaxWidth = 360
const rightSidebarMinWidth = 280
const rightSidebarDefaultWidth = 360
const rightSidebarMaxWidth = 600

type ProjectRestoreRuntimeState = {
  projects: ProjectSummary[]
  workspaces: Record<string, ProjectWorkspaceSnapshot>
  activeProjectId: string
  activeSnapshot: ProjectWorkspaceSnapshot
}

type ImportIssueDialogState = {
  title: string
  entries: Array<{
    fileName: string
    code: string
    message: string
  }>
}

const sourceParsePendingWarningCodes = new Set(["parse_deferred", "parse_queued", "parse_running"])
const desktopImportRejectedWarningCodes = new Set([
  "unsupported_format",
  "parse_failed",
  "import_parse_failed",
  "cclib_parse_empty",
  "cclib_parse_failed",
  "cclib_unavailable",
  "full_file_read_failed",
  "source_file_too_large",
  "source_materialize_failed",
  "import_preview_missing",
  "import_preview_failed",
])
const maxBrowserProjectPackageBytes = 512 * 1024 * 1024

type WorkspaceMaximizeRestore = {
  leftSidebarOpen: boolean
  compactLeftRailOpen: boolean
  rightSidebarOpen: boolean
  structuresOpen: boolean
}

function sameToolbarPlacement(a: ToolbarPlacement, b: ToolbarPlacement): boolean {
  if (a.mode !== b.mode) return false
  if (a.mode === "floating" && b.mode === "floating") return a.x === b.x && a.y === b.y
  return a.y === b.y
}

function initialDesktopPreferences(): DesktopPreferences {
  if (typeof window === "undefined" || typeof window.localStorage?.getItem !== "function") {
    return defaultDesktopPreferences
  }
  const storedDecimals = window.localStorage.getItem(energyDecimalPlacesStorageKey)
  return normalizeDesktopPreferences({
    ...defaultDesktopPreferences,
    appearance: window.localStorage.getItem("rxncanvas-appearance"),
    energyOutputUnit: window.localStorage.getItem(energyUnitStorageKey),
    energyDecimalPlaces: storedDecimals?.trim() ? Number(storedDecimals) : null,
    abbreviateGroups: window.localStorage.getItem(abbreviateGroupsStorageKey) !== "false",
  })
}

function initialProjectRailWidth(): number {
  if (typeof window === "undefined" || typeof window.localStorage?.getItem !== "function") {
    return projectRailDefaultWidth
  }
  const stored = window.localStorage.getItem(projectRailWidthStorageKey)
  if (stored === null) return projectRailDefaultWidth
  const storedWidth = Number(stored)
  return Number.isFinite(storedWidth)
    ? clamp(storedWidth, projectRailMinWidth, projectRailMaxWidth)
    : projectRailDefaultWidth
}

function initialRightSidebarWidth(): number {
  if (typeof window === "undefined" || typeof window.localStorage?.getItem !== "function") {
    return rightSidebarDefaultWidth
  }
  const stored = window.localStorage.getItem(rightSidebarWidthStorageKey)
  if (stored === null) return rightSidebarDefaultWidth
  const storedWidth = Number(stored)
  return Number.isFinite(storedWidth)
    ? clamp(storedWidth, rightSidebarMinWidth, rightSidebarMaxWidth)
    : rightSidebarDefaultWidth
}

function initialToolbarPlacement(): ToolbarPlacement {
  if (typeof window === "undefined" || typeof window.localStorage?.getItem !== "function") {
    return { mode: "floating", x: 0, y: 10 }
  }
  try {
    const raw = window.localStorage.getItem("rxncanvas-toolbar-placement")
    if (!raw) return { mode: "floating", x: 0, y: 10 }
    const parsed = JSON.parse(raw) as Partial<ToolbarPlacement>
    if (parsed.mode === "left" || parsed.mode === "right") {
      return { mode: parsed.mode, y: Number.isFinite((parsed as { y?: number }).y) ? Number((parsed as { y?: number }).y) : 10 }
    }
    if (parsed.mode === "floating") {
      return {
        mode: "floating",
        x: Number.isFinite((parsed as { x?: number }).x) ? Number((parsed as { x?: number }).x) : 0,
        y: Number.isFinite((parsed as { y?: number }).y) ? Number((parsed as { y?: number }).y) : 10,
      }
    }
  } catch {
    // ignore malformed state
  }
  return { mode: "floating", x: 0, y: 10 }
}

const PathComparison = lazy(() => import("./pathComparison/PathComparison"))

export function App() {
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const canvasWorldRef = useRef<HTMLDivElement | null>(null)
  const canvasStageRef = useRef<HTMLDivElement | null>(null)
  const toolbarRef = useRef<HTMLDivElement | null>(null)
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const imageInputRef = useRef<HTMLInputElement | null>(null)
  const projectInputRef = useRef<HTMLInputElement | null>(null)
  const pendingImportProjectIdRef = useRef<string | null>(null)
  const autosaveImportDepthRef = useRef(new Map<string, number>())
  const savingRef = useRef<ReturnType<typeof useProjectSaving> | null>(null)
  const activeProjectIdRef = useRef("")
  const activeCanvasTabIdRef = useRef("canvas-1")
  const projectLifecycleGenerationRef = useRef(new Map<string, number>())
  const projectForgetInFlightRef = useRef(new Set<string>())
  const projectRestoreStateRef = useRef<ProjectRestoreRuntimeState | null>(null)
  const restoreStartupProjectPackagesRef = useRef<RestoreStartupProjectPackagesHandler | null>(null)
  const stageSourceFilesForProjectRef = useRef<((projectId: string, importedFiles: ImportSourceFile[], options?: StageSourceFilesOptions) => Promise<void>) | null>(null)
  const desktopImportFrameBatchersRef = useRef(new Set<AnimationFrameBatcher<ImportSourceFile>>())
  const appDisposedRef = useRef(false)
  const projectDirectoriesRef = useRef<Record<string, string>>({})
  const settingsReturnFocusRef = useRef<HTMLElement | null>(null)
  const nodeResizeCleanupRef = useRef<(() => void) | null>(null)
  const lastImagePasteAtRef = useRef(0)
  const canvasClipboardRef = useRef<CanvasClipboardPayload | null>(null)
  const canvasClipboardPasteIndexRef = useRef(0)
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [projectWorkspaces, setProjectWorkspaces] = useState<Record<string, ProjectWorkspaceSnapshot>>({})
  const projectWorkspacesRef = useRef<Record<string, ProjectWorkspaceSnapshot>>({})
  useLayoutEffect(() => { projectWorkspacesRef.current = projectWorkspaces }, [projectWorkspaces])
  const [activeProjectId, setActiveProjectId] = useState("")
  const [files, setFiles] = useState<SourceFile[]>([])
  const [nodes, setNodes] = useState<FlowNode[]>([])
  const [edges, setEdges] = useState<FlowEdge[]>([])
  const [barriers, setBarriers] = useState<FlowBarrier[]>([])
  const [annotations, setAnnotations] = useState<CanvasAnnotation[]>([])
  const [comparisonAnnotations, setComparisonAnnotations] = useState<CanvasAnnotation[]>([])
  const comparisonAnnotationsRef = useRef<CanvasAnnotation[]>([])
  useLayoutEffect(() => { comparisonAnnotationsRef.current = comparisonAnnotations }, [comparisonAnnotations])
  const [viewport, setViewport] = useState<CanvasViewport>(() => defaultCanvasViewport(null))
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([])
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<string[]>([])
  const [selectedBarrierIds, setSelectedBarrierIds] = useState<string[]>([])
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null)
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([])
  const [lastSelectedFileId, setLastSelectedFileId] = useState<string | null>(null)
  const [dragState, setDragState] = useState<CanvasDragState<CanvasEditSnapshot> | null>(null)
  const [connectionDraft, setConnectionDraft] = useState<ConnectionDraft | null>(null)
  const [barrierDraft, setBarrierDraft] = useState<BarrierDraft | null>(null)
  const [tool, setTool] = useState<CanvasTool>("pan")
  const [inspectorMode, setInspectorMode] = useState<InspectorMode>("inspector")
  const initialLayoutPreference = useMemo(() => loadWorkbenchLayoutPreference(), [])
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(initialLayoutPreference.leftSidebarOpen)
  const [projectRailWidth, setProjectRailWidth] = useState(() => initialProjectRailWidth())
  const [rightSidebarOpen, setRightSidebarOpen] = useState(initialLayoutPreference.rightSidebarOpen)
  const [rightSidebarWidth, setRightSidebarWidth] = useState(() => initialRightSidebarWidth())
  const [isCompactLayout, setIsCompactLayout] = useState(() => (
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 1180px)").matches
      : false
  ))
  const [compactLeftRailOpen, setCompactLeftRailOpen] = useState(false)
  const [canvasTabs, setCanvasTabs] = useState<CanvasTabState[]>([])
  const [activeCanvasTabId, setActiveCanvasTabId] = useState("canvas-1")
  const canvasTabsRef = useRef<CanvasTabState[]>([])
  useLayoutEffect(() => { canvasTabsRef.current = canvasTabs }, [canvasTabs])
  const { key: canvasViewKey, viewMode, setViewMode, comparison, comparisonFor, structuresOpen, setStructuresOpen, forgetViews } = useCanvasViews(activeProjectId, activeCanvasTabId)
  const [keyboardEdgeSourceId, setKeyboardEdgeSourceId] = useState<string | null>(null)
  const [exportBusy, setExportBusy] = useState(false)
  const [exportStatus, setExportStatus] = useState("")
  const exportFailure = useMemo<ProjectValidationPayload | null>(() => exportStatus.startsWith("Export failed:")
    ? { title: "Could not export report", valid: false, summary: {}, issues: [{ severity: "error", code: "export_failed", message: exportStatus }] }
    : null, [exportStatus])
  const [energySettings, setEnergySettings] = useState(defaultProjectEnergySettings)
  const [engineStatus, setEngineStatus] = useState<DesktopEngineStatus | null>(null)
  const [engineStartupAttempt, setEngineStartupAttempt] = useState(0)
  const [projectValidation, setProjectValidation] = useState<ProjectValidationPayload | null>(null)
  const [importIssueDialog, setImportIssueDialog] = useState<ImportIssueDialogState | null>(null)
  const [candidateReview, setCandidateReview] = useState<CandidateReviewState | null>(null)
  const [candidateRegisterBusy, setCandidateRegisterBusy] = useState(false)
  const [structurePreviewNodeId, setStructurePreviewNodeId] = useState<string | null>(null)
  const [structureEditorNodeId, setStructureEditorNodeId] = useState<string | null>(null)
  const structureEditorReturnFocusRef = useRef<HTMLElement | null>(null)
  const [historyPast, setHistoryPast] = useState<CanvasEditSnapshot[]>([])
  const [historyFuture, setHistoryFuture] = useState<CanvasEditSnapshot[]>([])
  const [desktopPreferences, setDesktopPreferences] = useState<DesktopPreferences>(() => initialDesktopPreferences())
  const energyDisplayOptions = useMemo<EnergyDisplayOptions>(() => ({
    ...energySettings,
    outputUnit: desktopPreferences.energyOutputUnit,
    decimalPlaces: desktopPreferences.energyDecimalPlaces ?? undefined,
  }), [energySettings, desktopPreferences.energyOutputUnit, desktopPreferences.energyDecimalPlaces])
  const [systemPrefersDark, setSystemPrefersDark] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false
    return window.matchMedia("(prefers-color-scheme: dark)").matches
  })
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [sourceOpenerApps, setSourceOpenerApps] = useState<SourceOpenerApps>({})
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [canvasContextMenu, setCanvasContextMenu] = useState<CanvasContextMenuRequest | null>(null)
  const [renameEditingNodeId, setRenameEditingNodeId] = useState<string | null>(null)
  const [editingAnnotationId, setEditingAnnotationId] = useState<string | null>(null)
  const [toolbarPlacement, setToolbarPlacement] = useState<ToolbarPlacement>(() => initialToolbarPlacement())
  const [toolbarMetrics, setToolbarMetrics] = useState<ToolbarMetrics | null>(null)
  const [toolbarExtraHost, setToolbarExtraHost] = useState<HTMLSpanElement | null>(null)
  const comparisonActionsRef = useRef<ComparisonToolbarActions | null>(null)
  const [comparisonToolbarState, setComparisonToolbarState] = useState<ComparisonToolbarState>({
    canUndo: false,
    canRedo: false,
    editable: false,
  })
  const [maximizeRestore, setMaximizeRestore] = useState<WorkspaceMaximizeRestore | null>(null)
  const [canvasRightTab, setCanvasRightTab] = useState<CanvasRightTab>("node")
  const [comparisonRightTab, setComparisonRightTab] = useState<ComparisonRightTab>("structure")
  const autoSourceTabRef = useRef(false)
  const handleCanvasRightTabChange = useCallback((tab: CanvasRightTab) => {
    autoSourceTabRef.current = false
    setCanvasRightTab(tab)
  }, [])
  const [comparisonControlsHost, setComparisonControlsHost] = useState<HTMLDivElement | null>(null)
  const [comparisonSidebarHost, setComparisonSidebarHost] = useState<HTMLDivElement | null>(null)
  const [comparisonHasRoute, setComparisonHasRoute] = useState(true)
  const [startupRestorePending, setStartupRestorePending] = useState(() => Boolean(window.rxncanvasDesktop?.getStartupProjectContent))

  useEffect(() => {
    if (!activeProjectId) return
    let canceled = false
    void auditStoredProject(activeProjectId, () => canceled).then(issues => {
      if (!canceled && issues.length) setProjectValidation(current => ({ valid: false, summary: {}, issues: [...(current?.issues ?? []).filter(issue => issue.code !== "embedded_file_damaged"), ...issues] }))
    }).catch(error => {
      if (!canceled) setProjectValidation({ valid: false, summary: {}, issues: [{ severity: "error", code: "project_audit_failed", message: error.message }] })
    })
    return () => { canceled = true }
  }, [activeProjectId])

  useEffect(() => {
    if (!activeProjectId) return
    let canceled = false
    const ids = new Set(nodes.filter(node => !node.manualStructureMolfile).map(node => node.sourceFileId))
    const missing = files.filter(file => ids.has(file.id) && file.parse && [file.parse.coordinatePreview, ...file.parse.candidates.map(candidate => candidate.coordinatePreview)]
      .some(preview => preview?.structureIndex !== undefined && !preview.atoms))
    if (missing.length) void loadSourceDetails(activeProjectId, missing, ["atoms"]).then(loaded => {
      if (canceled) return
      const replacements = new Map(loaded.map(file => [file.id, file]))
      setFiles(current => current.map(file => replacements.get(file.id)?.checksum === file.checksum ? replacements.get(file.id)! : file))
    }).catch(error => {
      if (!canceled) setProjectValidation({ valid: false, summary: {}, issues: [{ severity: "error", code: "source_details_failed", message: error.message }] })
    })
    return () => { canceled = true }
  }, [activeProjectId, activeCanvasTabId, nodes, files])

  useEffect(() => {
    if (!activeProjectId) return
    let canceled = false
    const missing = annotations.filter((item): item is Extract<CanvasAnnotation, { type: "image" }> => item.type === "image" && Boolean(item.imageFile) && !item.dataUrl)
    if (missing.length) void Promise.all(missing.map(async item => ({ ...item, dataUrl: await loadProjectImage(activeProjectId, item.imageFile!, item.imageMediaType!) }))).then(loaded => {
      if (canceled) return
      const replacements = new Map(loaded.map(item => [item.id, item]))
      setAnnotations(current => current.map(item => {
        const replacement = replacements.get(item.id)
        return item.type === "image" && replacement && replacement.imageFile === item.imageFile ? { ...item, dataUrl: replacement.dataUrl } : item
      }))
    }).catch(error => {
      if (!canceled) setProjectValidation({ valid: false, summary: {}, issues: [{ severity: "error", code: "image_load_failed", message: error.message }] })
    })
    return () => { canceled = true }
  }, [activeProjectId, activeCanvasTabId, annotations])

  useEffect(() => {
    if (!activeProjectId) return
    let canceled = false
    const missing = comparisonAnnotations.filter((item): item is Extract<CanvasAnnotation, { type: "image" }> => item.type === "image" && Boolean(item.imageFile) && !item.dataUrl)
    if (missing.length) void Promise.all(missing.map(async item => ({ ...item, dataUrl: await loadProjectImage(activeProjectId, item.imageFile!, item.imageMediaType!) }))).then(loaded => {
      if (canceled) return
      const replacements = new Map(loaded.map(item => [item.id, item]))
      setComparisonAnnotations(current => current.map(item => {
        const replacement = replacements.get(item.id)
        return item.type === "image" && replacement && replacement.imageFile === item.imageFile ? { ...item, dataUrl: replacement.dataUrl } : item
      }))
    }).catch(error => {
      if (!canceled) setProjectValidation({ valid: false, summary: {}, issues: [{ severity: "error", code: "image_load_failed", message: error.message }] })
    })
    return () => { canceled = true }
  }, [activeProjectId, activeCanvasTabId, comparisonAnnotations])

  const beginAutosaveImportGate = useCallback((projectId: string) => {
    autosaveImportDepthRef.current.set(
      projectId,
      (autosaveImportDepthRef.current.get(projectId) ?? 0) + 1,
    )
    let released = false
    return () => {
      if (released) return
      released = true
      const depth = autosaveImportDepthRef.current.get(projectId) ?? 0
      if (depth > 1) {
        autosaveImportDepthRef.current.set(projectId, depth - 1)
        return
      }
      autosaveImportDepthRef.current.delete(projectId)
      window.setTimeout(() => {
        if (appDisposedRef.current || autosaveImportDepthRef.current.has(projectId)) return
        void savingRef.current?.save(projectId, { automatic: true })
      }, 0)
    }
  }, [])

  useEffect(() => {
    saveWorkbenchLayoutPreference({ schemaVersion: 1, leftSidebarOpen, rightSidebarOpen })
  }, [leftSidebarOpen, rightSidebarOpen])

  useEffect(() => {
    if (viewMode !== "comparison") {
      setComparisonHasRoute(true)
      return
    }
    setComparisonHasRoute(nodes.length > 0)
  }, [canvasViewKey, nodes.length, viewMode])

  const rememberProjectDirectory = useCallback((projectId: string, projectDirectory?: string | null) => {
    if (!projectId) return
    if (projectDirectory) {
      projectDirectoriesRef.current[projectId] = projectDirectory
      return
    }
    if (projectDirectory === null) delete projectDirectoriesRef.current[projectId]
  }, [])
  const handleRenameRequestHandled = useCallback((nodeId: string) => {
    setRenameEditingNodeId((current) => current === nodeId ? null : current)
  }, [])
  const toolbarDragOffsetRef = useRef<Point | null>(null)
  const toolbarDragMetricsRef = useRef<ToolbarMetrics | null>(null)
  const toolbarDragPlacementRef = useRef<{ x: number; y: number } | null>(null)
  const toolbarFloatingSizeRef = useRef<{ width: number; height: number } | null>(null)

  const appStateSetters = useMemo(() => ({
    setProjects,
    setProjectWorkspaces,
    setActiveProjectId,
    setProjectValidation,
    setFiles,
    setNodes,
    setEdges,
    setBarriers,
    setAnnotations,
    setComparisonAnnotations,
    setViewport,
    setSelectedNodeIds,
    setSelectedEdgeIds,
    setSelectedBarrierIds,
    setSelectedFileId,
    setSelectedFileIds,
    setLastSelectedFileId,
    setEnergySettings,
    setInspectorMode,
    setKeyboardEdgeSourceId,
    setConnectionDraft,
    setBarrierDraft,
    setDragState,
    setCandidateReview,
    setCandidateRegisterBusy,
    setStructurePreviewNodeId,
    setStructureEditorNodeId,
  }), [])

  const canvasEditHistorySetters = useMemo<CanvasEditHistorySetters>(() => ({
    setHistoryPast,
    setHistoryFuture,
  }), [])

  const selectedNodeId = lastSelectedId(selectedNodeIds)
  const selectedNode = selectedNodeId ? nodes.find((node) => node.id === selectedNodeId) ?? null : null
  const selectedFile = selectedFileId ? files.find((file) => file.id === selectedFileId) ?? null : null
  const selectionContextKey = `${selectedNode?.id ?? ""}|${selectedFile?.id ?? ""}`
  const lastSelectionContextRef = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (lastSelectionContextRef.current === selectionContextKey) return
    lastSelectionContextRef.current = selectionContextKey
    if (!selectedNode && selectedFile) {
      autoSourceTabRef.current = true
      setCanvasRightTab("source")
      return
    }
    if (selectedNode && autoSourceTabRef.current) {
      autoSourceTabRef.current = false
      setCanvasRightTab("node")
    }
  }, [selectedFile, selectedNode, selectionContextKey])
  const structurePreviewNode = structurePreviewNodeId ? nodes.find((node) => node.id === structurePreviewNodeId) ?? null : null
  const structureEditorNode = structureEditorNodeId ? nodes.find((node) => node.id === structureEditorNodeId) ?? null : null
  const activeCanvasTab = canvasTabs.find(tab => tab.id === activeCanvasTabId)
  const activeProject = projects.find((project) => project.id === activeProjectId) ?? projects[0]
  const comparing = viewMode === "comparison"
  const leftSidebarVisible = isCompactLayout ? compactLeftRailOpen : leftSidebarOpen
  const rightPanelVisible = comparing ? (structuresOpen && comparisonHasRoute) : rightSidebarOpen
  const rightPanelOpen = Boolean(activeProject) && rightPanelVisible
  const anySidebarOpen = leftSidebarVisible || rightPanelVisible
  const workspaceMaximized = Boolean(maximizeRestore) && !anySidebarOpen
  const canToggleWorkspaceMaximize = anySidebarOpen || Boolean(maximizeRestore)
  const rightPanelAction = `${rightPanelVisible ? "Collapse" : "Expand"} ${comparing ? "structures" : "node sidebar"}`
  const tableDrawerOpen = viewMode === "table"
  const canvasEditing = viewMode === "canvas"
  const currentCanvasSnapshot = useMemo(() => canvasTabSnapshotFromState({
    nodes,
    edges,
    barriers,
    annotations,
    comparisonAnnotations,
    viewport,
    selectedNodeIds,
    selectedEdgeIds,
    selectedBarrierIds,
  }), [annotations, barriers, comparisonAnnotations, edges, nodes, selectedBarrierIds, selectedEdgeIds, selectedNodeIds, viewport])
  const projectCanvases = useMemo(() => projectCanvasesFromCanvasTabs({
    tabs: canvasTabs,
    activeTabId: activeCanvasTabId,
    activeSnapshot: currentCanvasSnapshot,
  }), [activeCanvasTabId, canvasTabs, currentCanvasSnapshot])
  const projectGraphIds = useMemo(() => ({
    nodeIds: projectCanvases.flatMap((canvas) => canvas.nodes.map((node) => node.id)),
    edgeIds: projectCanvases.flatMap((canvas) => canvas.edges.map((edge) => edge.id)),
    barrierIds: projectCanvases.flatMap((canvas) => canvas.barriers.map((barrier) => barrier.id)),
  }), [projectCanvases])
  const openCanvasTabs = useMemo(() => canvasTabs.filter(tab => !tab.closed), [canvasTabs])
  const autosaveInput = useMemo<ProjectSaveInput | null>(() => activeProject ? ({
    project: activeProject,
    files,
    canvases: projectCanvases,
    activeCanvasId: activeCanvasTabId,
    energySettings,
    lifecycleGeneration: projectLifecycleGenerationRef.current.get(activeProject.id) ?? 0,
  }) : null, [activeCanvasTabId, activeProject, files, projectCanvases, energySettings])
  const documentInputs = useMemo(() => projects.flatMap((project) => {
    if (project.id === activeProjectId) return autosaveInput ? [autosaveInput] : []
    const snapshot = projectWorkspaces[project.id]
    return snapshot ? [projectSaveInput(project, snapshot, projectLifecycleGenerationRef.current.get(project.id) ?? 0)] : []
  }), [activeProjectId, autosaveInput, projectWorkspaces, projects])
  const saving = useProjectSaving({
    inputs: documentInputs,
    autosaveEnabled: desktopPreferences.autosaveEnabled,
    imports: autosaveImportDepthRef.current,
    onSaved: (input, result, savedFiles) => {
      rememberProjectDirectory(input.project.id, result.projectDirectory)
      if (!savedFiles) return
      if (activeProjectIdRef.current === input.project.id) {
        setFiles((current) => sourceFilesWithSavedMetadata(current, savedFiles, input.files))
      } else {
        setProjectWorkspaces((current) => {
          const workspace = current[input.project.id]
          if (!workspace) return current
          return { ...current, [input.project.id]: { ...workspace, files: sourceFilesWithSavedMetadata(workspace.files, savedFiles, input.files) } }
        })
      }
    },
    onValidation: (projectId, validation) => {
      if (activeProjectIdRef.current === projectId) setProjectValidation(validation)
    },
  })
  savingRef.current = saving
  const candidateReviewBlocked = Boolean(settingsOpen || importIssueDialog || structurePreviewNode || structureEditorNode || saving.confirmation)
  const appModalOpen = candidateReviewBlocked || Boolean(candidateReview)
  const nodeMap = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes])
  const activeProjectLabel = activeProject?.label ?? "Untitled Study"
  const activeCanvasLabel = activeCanvasTab?.label ?? activeProjectLabel
  const isMacDesktop = window.rxncanvasDesktop?.platform === "darwin"
  const isMacCopyDragPlatform = isMacDesktop || /Mac|iPhone|iPad|iPod/.test(window.navigator.platform)
  const theme = effectiveThemeFromAppearance(desktopPreferences.appearance, systemPrefersDark)
  const [desktopWindowState, setDesktopWindowState] = useState({ isFullScreen: false, isMaximized: false })
  const appShellStyle = useMemo(() => ({
    "--rxncanvas-project-rail-width": `${projectRailWidth}px`,
    "--rxncanvas-inspector-width": `${rightSidebarWidth}px`,
    "--rxncanvas-right-panel-raw-width": `${rightSidebarWidth}px`,
    "--rxncanvas-right-panel-width": `${rightSidebarWidth}px`,
  } as CSSProperties), [projectRailWidth, rightSidebarWidth])
  const nodeIdSet = useMemo(() => new Set(nodes.map((node) => node.id)), [nodes])
  const energyRowsSignature = useMemo(
    () => buildEnergyRowsSignature(nodes, edges, energyDisplayOptions),
    [edges, energyDisplayOptions, nodes],
  )
  const energyRows = useMemo(
    () => energyTableRows(nodes, energyDisplayOptions, edges),
    [energyRowsSignature],
  )
  const relativeEnergyByNodeId = useMemo<BarrierRelativeEnergyLookup>(
    () => new Map(energyRows.map((row) => [row.nodeId, row.relative])),
    [energyRows],
  )
  const relativeZeroNodeId = useMemo(
    () => relativeEnergyZeroNode(nodes, energyDisplayOptions, edges)?.id ?? null,
    [edges, energyDisplayOptions, nodes],
  )
  const hasCanvasSelection = selectionHasItems({
    nodeIds: selectedNodeIds,
    edgeIds: selectedEdgeIds,
    barrierIds: selectedBarrierIds,
  })
  const pointerMoveFrameRef = useRef<number | null>(null)
  const pendingPointerMoveRef = useRef<{ pointerId: number; clientX: number; clientY: number } | null>(null)
  const pointerSurfaceRef = useRef<{ pointerId: number; origin: Point | null } | null>(null)
  const {
    getViewport, previewCanvasViewport, finishCanvasViewportPreview,
    startNodeDragPreview, previewNodePosition, startNodeResizePreview, previewNodeSize, clearDragPreview,
  } = useCanvasPreview({
    canvasRef, canvasWorldRef, viewport, nodeMap, edges, barriers, energyDisplayOptions, relativeEnergyByNodeId,
  })

  useLayoutEffect(() => {
    activeProjectIdRef.current = activeProjectId
  }, [activeProjectId])

  useLayoutEffect(() => {
    activeCanvasTabIdRef.current = activeCanvasTabId
  }, [activeCanvasTabId])

  const commitMinimapViewport = useCallback((nextViewport: CanvasViewport) => {
    finishCanvasViewportPreview()
    setViewport(nextViewport)
  }, [finishCanvasViewportPreview])

  useEffect(() => {
    if (anySidebarOpen && maximizeRestore) setMaximizeRestore(null)
  }, [anySidebarOpen, maximizeRestore])

  useEffect(() => {
    if (!comparing) {
      setComparisonToolbarState({ canUndo: false, canRedo: false, editable: false })
    }
  }, [comparing])

  useLayoutEffect(() => {
    const stage = canvasStageRef.current
    const toolbar = toolbarRef.current
    if (!stage || !toolbar) return
    const updateToolbarMetrics = () => {
      if (toolbarDragOffsetRef.current) return
      const stageRect = stage.getBoundingClientRect()
      const toolbarRect = toolbar.getBoundingClientRect()
      if (stageRect.width <= 0 || stageRect.height <= 0 || toolbarRect.width <= 0 || toolbarRect.height <= 0) return
      const nextMetrics: ToolbarMetrics = {
        stageWidth: stageRect.width,
        stageHeight: stageRect.height,
        toolbarWidth: toolbarRect.width,
        toolbarHeight: toolbarRect.height,
      }
      setToolbarMetrics((current) => (
        current
        && current.stageWidth === nextMetrics.stageWidth
        && current.stageHeight === nextMetrics.stageHeight
        && current.toolbarWidth === nextMetrics.toolbarWidth
        && current.toolbarHeight === nextMetrics.toolbarHeight
          ? current
          : nextMetrics
      ))
      if (toolbarPlacement.mode === "floating") {
        toolbarFloatingSizeRef.current = {
          width: toolbarRect.width,
          height: toolbarRect.height,
        }
      }
      setToolbarPlacement((current) => {
        const seeded = current.mode === "floating" && current.x === 0
          ? defaultFloatingToolbarPlacement(nextMetrics)
          : current
        const clamped = clampToolbarPlacement(seeded, nextMetrics)
        return sameToolbarPlacement(current, clamped) ? current : clamped
      })
    }

    updateToolbarMetrics()
    window.addEventListener("resize", updateToolbarMetrics)
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateToolbarMetrics) : null
    observer?.observe(stage)
    observer?.observe(toolbar)
    return () => {
      window.removeEventListener("resize", updateToolbarMetrics)
      observer?.disconnect()
    }
  }, [
    activeProjectId,
    startupRestorePending,
    leftSidebarOpen,
    rightSidebarOpen,
    structuresOpen,
    projectRailWidth,
    rightSidebarWidth,
    isCompactLayout,
    compactLeftRailOpen,
    toolbarPlacement.mode,
    viewMode,
  ])

  useEffect(() => {
    if (typeof window.localStorage?.setItem !== "function") return
    window.localStorage.setItem("rxncanvas-toolbar-placement", JSON.stringify(toolbarPlacement))
  }, [toolbarPlacement])

  useEffect(() => {
    if (typeof window.localStorage?.setItem !== "function") return
    window.localStorage.setItem(projectRailWidthStorageKey, String(projectRailWidth))
  }, [projectRailWidth])

  useEffect(() => {
    if (typeof window.localStorage?.setItem !== "function") return
    window.localStorage.setItem(rightSidebarWidthStorageKey, String(rightSidebarWidth))
  }, [rightSidebarWidth])

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return
    const media = window.matchMedia("(max-width: 1180px)")
    const update = () => setIsCompactLayout(media.matches)
    update()
    media.addEventListener?.("change", update)
    return () => media.removeEventListener?.("change", update)
  }, [])

  useEffect(() => {
    if (!tableDrawerOpen) return
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setViewMode("canvas")
    }
    window.addEventListener("keydown", closeOnEscape)
    return () => window.removeEventListener("keydown", closeOnEscape)
  }, [tableDrawerOpen, setViewMode])

  const handleToolbarDragStart = useCallback((event: PointerEvent<HTMLButtonElement>) => {
    const stage = canvasStageRef.current
    const toolbar = toolbarRef.current
    if (!stage || !toolbar) return
    const stageRect = stage.getBoundingClientRect()
    const toolbarRect = toolbar.getBoundingClientRect()
    const currentMetrics: ToolbarMetrics = {
      stageWidth: stageRect.width || toolbarMetrics?.stageWidth || 0,
      stageHeight: stageRect.height || toolbarMetrics?.stageHeight || 0,
      toolbarWidth: toolbarRect.width || toolbarMetrics?.toolbarWidth || 0,
      toolbarHeight: toolbarRect.height || toolbarMetrics?.toolbarHeight || 0,
    }
    if (currentMetrics.stageWidth <= 0 || currentMetrics.stageHeight <= 0) return
    const floatingSize = toolbarFloatingSizeRef.current
    const dragMetrics: ToolbarMetrics = toolbarPlacement.mode === "floating"
      ? currentMetrics
      : {
          stageWidth: currentMetrics.stageWidth,
          stageHeight: currentMetrics.stageHeight,
          toolbarWidth: floatingSize?.width ?? 722,
          toolbarHeight: floatingSize?.height ?? 50,
        }
    const floatingSeed: { mode: "floating"; x: number; y: number } = toolbarPlacement.mode === "floating"
      ? toolbarPlacement
      : {
          mode: "floating" as const,
          x: toolbarPlacement.mode === "right" ? stageRect.width - dragMetrics.toolbarWidth - 10 : 10,
          y: toolbarPlacement.y,
        }
    const seededPlacementResult = clampToolbarPlacement(floatingSeed, dragMetrics)
    const seededPlacement = {
      x: seededPlacementResult.mode === "floating" ? seededPlacementResult.x : floatingSeed.x,
      y: seededPlacementResult.y,
    }
    toolbarDragOffsetRef.current = toolbarPlacement.mode === "floating"
      ? {
          x: event.clientX - toolbarRect.left,
          y: event.clientY - toolbarRect.top,
        }
      : {
          x: dragMetrics.toolbarWidth / 2,
          y: Math.min(
            Math.max(event.clientY - toolbarRect.top, 12),
            Math.max(12, dragMetrics.toolbarHeight - 12),
          ),
        }
    toolbarDragMetricsRef.current = dragMetrics
    toolbarDragPlacementRef.current = seededPlacement
    setToolbarPlacement({ mode: "floating", x: seededPlacement.x, y: seededPlacement.y })
    const handlePointerMove = (moveEvent: globalThis.PointerEvent) => {
      const currentStage = canvasStageRef.current
      const dragOffset = toolbarDragOffsetRef.current
      const metrics = toolbarDragMetricsRef.current
      if (!currentStage || !dragOffset || !metrics) return
      const stageBounds = currentStage.getBoundingClientRect()
      const nextX = moveEvent.clientX - stageBounds.left - dragOffset.x
      const nextY = moveEvent.clientY - stageBounds.top - dragOffset.y
      const nextPlacementResult = clampToolbarPlacement({ mode: "floating", x: nextX, y: nextY }, metrics)
      const nextPlacement = {
        x: nextPlacementResult.mode === "floating" ? nextPlacementResult.x : nextX,
        y: nextPlacementResult.y,
      }
      toolbarDragPlacementRef.current = nextPlacement
      setToolbarPlacement({ mode: "floating", x: nextPlacement.x, y: nextPlacement.y })
    }
    const handlePointerUp = () => {
      if (!toolbarDragOffsetRef.current) return
      const metrics = toolbarDragMetricsRef.current
      const candidate = toolbarDragPlacementRef.current
      toolbarDragOffsetRef.current = null
      toolbarDragMetricsRef.current = null
      toolbarDragPlacementRef.current = null
      if (metrics) {
        const floatingCandidate = candidate ?? seededPlacement
        setToolbarPlacement(resolveToolbarDropPlacement(floatingCandidate, metrics))
      }
      window.removeEventListener("pointermove", handlePointerMove)
      window.removeEventListener("pointerup", handlePointerUp)
    }
    window.addEventListener("pointermove", handlePointerMove)
    window.addEventListener("pointerup", handlePointerUp)
    event.currentTarget.setPointerCapture?.(event.pointerId)
    event.preventDefault()
    event.stopPropagation()
  }, [toolbarMetrics, toolbarPlacement])

  const toolbarStyle = useMemo(() => {
    if (!toolbarMetrics) return undefined
    if (toolbarPlacement.mode === "floating") {
      return {
        "--rxncanvas-toolbar-left": `${toolbarPlacement.x}px`,
        "--rxncanvas-toolbar-top": `${toolbarPlacement.y}px`,
        "--rxncanvas-toolbar-right": "auto",
        "--rxncanvas-toolbar-transform": "none",
      } as CSSProperties
    }
    const dockRight = toolbarPlacement.mode === "right"
    return {
      "--rxncanvas-toolbar-left": dockRight ? "auto" : "10px",
      "--rxncanvas-toolbar-right": dockRight ? "10px" : "auto",
      "--rxncanvas-toolbar-top": `${toolbarPlacement.y}px`,
      "--rxncanvas-docked-toolbar-height": `${toolbarMetrics.toolbarHeight}px`,
      "--rxncanvas-toolbar-transform": "none",
    } as CSSProperties
  }, [toolbarMetrics, toolbarPlacement])

  const applyCanvasSelection = useCallback((selection: CanvasSelectionIds) => {
    applyCanvasSelectionState(appStateSetters, selection)
  }, [appStateSetters])

  const openStructurePreview = useCallback((nodeId: string) => {
    applyCanvasSelection({ nodeIds: [nodeId], edgeIds: [], barrierIds: [] })
    setKeyboardEdgeSourceId(null)
    setInspectorMode("inspector")
    setStructurePreviewNodeId(nodeId)
  }, [applyCanvasSelection])

  const currentEditSnapshot = useCallback(
    () => canvasEditSnapshot(nodes, edges, barriers, selectedNodeIds, selectedEdgeIds, selectedBarrierIds, annotations),
    [annotations, barriers, edges, nodes, selectedBarrierIds, selectedEdgeIds, selectedNodeIds],
  )

  const clearEditHistory = useCallback(() => {
    clearCanvasEditHistoryState(canvasEditHistorySetters)
  }, [canvasEditHistorySetters])

  const pushEditHistory = useCallback(
    (snapshot: CanvasEditSnapshot = currentEditSnapshot()) => {
      pushCanvasEditHistoryState(canvasEditHistorySetters, snapshot)
    },
    [canvasEditHistorySetters, currentEditSnapshot],
  )

  const currentProjectWorkspaceSnapshot = useCallback(() => projectWorkspaceSnapshot({
    files,
    canvases: projectCanvases,
    activeCanvasId: activeCanvasTabId,
    nodes,
    edges,
    barriers,
    annotations,
    comparisonAnnotations,
    viewport,
    selectedNodeIds,
    selectedEdgeIds,
    selectedBarrierIds,
    selectedFileId,
    selectedFileIds,
    lastSelectedFileId,
    energySettings,
    viewMode,
    inspectorMode,
  }), [
    annotations,
    comparisonAnnotations,
    energySettings,
    files,
    inspectorMode,
    lastSelectedFileId,
    selectedFileId,
    selectedFileIds,
    activeCanvasTabId,
    projectCanvases,
    viewMode,
  ])

  const currentCanvasTabSnapshot = useCallback((): CanvasTabSnapshot => currentCanvasSnapshot, [currentCanvasSnapshot])

  const applyCanvasTabSnapshot = useCallback((snapshot: CanvasTabSnapshot) => {
    setNodes(snapshot.nodes)
    setEdges(snapshot.edges)
    setBarriers(snapshot.barriers)
    setAnnotations(snapshot.annotations ?? [])
    setComparisonAnnotations(snapshot.comparisonAnnotations ?? [])
    setViewport(snapshot.viewport)
    setSelectedNodeIds(snapshot.selectedNodeIds)
    setSelectedEdgeIds(snapshot.selectedEdgeIds)
    setSelectedBarrierIds(snapshot.selectedBarrierIds)
    clearEditHistory()
  }, [clearEditHistory])

  const applyProjectWorkspaceSnapshot = useCallback((snapshot: ProjectWorkspaceSnapshot) => {
    const reconciledSnapshot = reconcileProjectWorkspaceSourceNodes(snapshot)
    setCanvasTabs(canvasTabsFromProjectCanvases(reconciledSnapshot.canvases))
    setActiveCanvasTabId(reconciledSnapshot.activeCanvasId)
    applyProjectWorkspaceSnapshotState(appStateSetters, reconciledSnapshot, clearEditHistory)
  }, [appStateSetters, clearEditHistory])


  const applyProjectTransition = useCallback((transition: ProjectTransitionApplication) => {
    const reconciledWorkspaces = Object.fromEntries(Object.entries(transition.workspaces).map(([projectId, snapshot]) => [
      projectId,
      reconcileProjectWorkspaceSourceNodes(snapshot),
    ]))
    const activeSnapshot = reconciledWorkspaces[transition.activeProjectId]
      ?? reconcileProjectWorkspaceSourceNodes(transition.activeSnapshot)
    const reconciledTransition = {
      ...transition,
      workspaces: {
        ...reconciledWorkspaces,
        [transition.activeProjectId]: activeSnapshot,
      },
      activeSnapshot,
    }
    projectRestoreStateRef.current = {
      projects: reconciledTransition.projects ?? projectRestoreStateRef.current?.projects ?? projects,
      workspaces: reconciledTransition.workspaces,
      activeProjectId: reconciledTransition.activeProjectId,
      activeSnapshot,
    }
    setCanvasTabs(canvasTabsFromProjectCanvases(activeSnapshot.canvases))
    setActiveCanvasTabId(activeSnapshot.activeCanvasId)
    applyProjectTransitionState(appStateSetters, reconciledTransition, clearEditHistory)
  }, [appStateSetters, clearEditHistory, projects])

  const applyDeferredProjectWorkspace = useCallback((
    projectId: string,
    prepared: PreparedProjectWorkspaceImport,
    options: StageSourceFilesOptions,
  ) => {
    const latestState = projectRestoreStateRef.current
    const latestSnapshot = latestState?.activeProjectId === projectId
      ? latestState.activeSnapshot
      : latestState?.workspaces[projectId]
    if (!latestState || !latestSnapshot) return
    const rebasedPrepared = rebasePreparedProjectWorkspaceImport(prepared, latestSnapshot, options)
    if (activeProjectIdRef.current !== projectId) {
      const snapshot = reconcileProjectWorkspaceSourceNodes(rebasedPrepared.snapshot)
      projectRestoreStateRef.current = {
        ...latestState,
        workspaces: { ...latestState.workspaces, [projectId]: snapshot },
      }
      setProjectWorkspaces((current) => Object.prototype.hasOwnProperty.call(current, projectId)
        ? { ...current, [projectId]: snapshot }
        : current)
      return
    }
    const transition = projectWorkspaceImportApplyTransition(rebasedPrepared)
    setCanvasTabs((current) => current.map((tab) => {
      const canvas = transition.snapshot.canvases.find((item) => item.id === tab.id)
      return canvas ? { ...tab, snapshot: canvasTabSnapshotFromState(canvas) } : tab
    }))
    const targetCanvasIsActive = !options.targetCanvasId
      || activeCanvasTabIdRef.current === options.targetCanvasId
    if (targetCanvasIsActive && transition.reviewState) setCandidateReview(transition.reviewState)
    if (targetCanvasIsActive && transition.shouldPushEditHistory) pushEditHistory()
    if (latestState?.activeProjectId === projectId) {
      projectRestoreStateRef.current = { ...latestState, activeSnapshot: transition.snapshot }
    }
    applyImportedWorkspaceSnapshotState(appStateSetters, {
      snapshot: transition.snapshot,
      keyboardEdgeSourceId: transition.keyboardEdgeSourceId,
    })
  }, [appStateSetters, pushEditHistory])

  const switchCanvasTab = useCallback((tabId: string) => {
    // Read the latest tabs so an image that finished reading for a background canvas is never overwritten.
    const tabs = canvasTabsRef.current.length > 0 ? canvasTabsRef.current : canvasTabs
    const currentSnapshot = currentCanvasTabSnapshot()
    const transition = switchCanvasTabState({
      tabs,
      activeTabId: activeCanvasTabId,
      nextTabId: tabId,
      currentSnapshot,
    })
    if (!transition) return
    setCanvasTabs(transition.tabs)
    setActiveCanvasTabId(transition.activeTabId)
    applyCanvasTabSnapshot(transition.snapshotToApply)
  }, [activeCanvasTabId, applyCanvasTabSnapshot, canvasTabs, currentCanvasTabSnapshot])

  const createCanvasTab = useCallback((projectId?: string) => {
    const targetProjectId = typeof projectId === "string" && projectId.length > 0 ? projectId : activeProjectId
    const currentSnapshot = currentCanvasTabSnapshot()
    const id = `canvas-${Date.now()}`
    const blankSnapshot: CanvasTabSnapshot = {
      nodes: [],
      edges: [],
      barriers: [],
      annotations: [],
      comparisonAnnotations: [],
      viewport: defaultCanvasViewport(canvasRef.current),
      selectedNodeIds: [],
      selectedEdgeIds: [],
      selectedBarrierIds: [],
    }
    if (targetProjectId !== activeProjectId) {
      const targetProject = projects.find((project) => project.id === targetProjectId)
      const targetWorkspace = projectWorkspaceSnapshot(
        projectWorkspaces[targetProjectId] ?? emptyProjectWorkspace(defaultCanvasViewport(canvasRef.current), targetProject?.label),
      )
      const targetTabs = canvasTabsFromProjectCanvases(targetWorkspace.canvases)
      const targetCurrentSnapshot = canvasTabSnapshotFromWorkspace(targetWorkspace)
      const targetTransition = createCanvasTabState({
        tabs: targetTabs,
        activeTabId: targetWorkspace.activeCanvasId,
        currentSnapshot: targetCurrentSnapshot,
        blankSnapshot,
        nextId: id,
        nextLabel: nextCanvasLabel(targetProject?.label ?? targetWorkspace.canvases[0]?.label ?? activeProjectLabel, targetTabs),
      })
      const activeSnapshot = projectWorkspaceSnapshot({
        ...targetWorkspace,
        canvases: projectCanvasesFromCanvasTabs({
          tabs: targetTransition.tabs,
          activeTabId: targetTransition.activeTabId,
          activeSnapshot: blankSnapshot,
        }),
        activeCanvasId: targetTransition.activeTabId,
        nodes: blankSnapshot.nodes,
        edges: blankSnapshot.edges,
        barriers: blankSnapshot.barriers,
        annotations: blankSnapshot.annotations,
        comparisonAnnotations: blankSnapshot.comparisonAnnotations,
        viewport: blankSnapshot.viewport,
        selectedNodeIds: blankSnapshot.selectedNodeIds,
        selectedEdgeIds: blankSnapshot.selectedEdgeIds,
        selectedBarrierIds: blankSnapshot.selectedBarrierIds,
        viewMode: "canvas",
      })
      applyProjectTransition({
        workspaces: {
          ...projectWorkspaces,
          [activeProjectId]: projectWorkspaceSnapshot(currentProjectWorkspaceSnapshot()),
          [targetProjectId]: activeSnapshot,
        },
        activeProjectId: targetProjectId,
        activeSnapshot,
        validation: null,
      })
      setCanvasTabs(targetTransition.tabs)
      setActiveCanvasTabId(targetTransition.activeTabId)
      return
    }
    const transition = createCanvasTabState({
      tabs: canvasTabs,
      activeTabId: activeCanvasTabId,
      currentSnapshot,
      blankSnapshot,
      nextId: id,
      nextLabel: nextCanvasLabel(activeProjectLabel, canvasTabs),
    })
    setCanvasTabs(transition.tabs)
    setActiveCanvasTabId(transition.activeTabId)
    applyCanvasTabSnapshot(transition.snapshotToApply)
  }, [
    activeCanvasTabId,
    activeProjectId,
    activeProjectLabel,
    applyCanvasTabSnapshot,
    applyProjectTransition,
    canvasTabs,
    currentCanvasTabSnapshot,
    currentProjectWorkspaceSnapshot,
    projectWorkspaces,
    projects,
  ])

  const renameCanvasTab = useCallback((tabId: string, label: string) => {
    setCanvasTabs((current) => renameCanvasTabState({ tabs: current, tabId, label }))
  }, [])

  const closeCanvasTab = useCallback((tabId: string) => {
    const currentSnapshot = currentCanvasTabSnapshot()
    const transition = closeCanvasTabState({
      tabs: canvasTabs,
      activeTabId: activeCanvasTabId,
      closedTabId: tabId,
      currentSnapshot,
    })
    if (!transition) return
    setCanvasTabs(transition.tabs)
    setActiveCanvasTabId(transition.activeTabId)
    applyCanvasTabSnapshot(transition.snapshotToApply)
  }, [activeCanvasTabId, applyCanvasTabSnapshot, canvasTabs, currentCanvasTabSnapshot])

  const deleteCanvasTab = useCallback((tabId: string) => {
    const currentSnapshot = currentCanvasTabSnapshot()
    const transition = deleteCanvasTabState({
      tabs: canvasTabs,
      activeTabId: activeCanvasTabId,
      deletedTabId: tabId,
      currentSnapshot,
    })
    if (!transition) return
    setCanvasTabs(transition.tabs)
    setActiveCanvasTabId(transition.activeTabId)
    applyCanvasTabSnapshot(transition.snapshotToApply)
    forgetViews(activeProjectId, tabId)
  }, [activeCanvasTabId, activeProjectId, applyCanvasTabSnapshot, canvasTabs, currentCanvasTabSnapshot, forgetViews])

  useEffect(() => {
    projectRestoreStateRef.current = {
      projects,
      workspaces: projectWorkspaces,
      activeProjectId,
      activeSnapshot: currentProjectWorkspaceSnapshot(),
    }
  }, [activeProjectId, currentProjectWorkspaceSnapshot, projectWorkspaces, projects])


  const undoEdit = useCallback(() => {
    undoCanvasEditAction({
      historyPast,
      historyFuture,
      currentSnapshot: currentEditSnapshot(),
      setters: canvasEditHistorySetters,
      appStateSetters,
    })
  }, [appStateSetters, canvasEditHistorySetters, currentEditSnapshot, historyFuture, historyPast])

  const redoEdit = useCallback(() => {
    redoCanvasEditAction({
      historyPast,
      historyFuture,
      currentSnapshot: currentEditSnapshot(),
      setters: canvasEditHistorySetters,
      appStateSetters,
    })
  }, [appStateSetters, canvasEditHistorySetters, currentEditSnapshot, historyFuture, historyPast])

  const fitCanvasViewport = useCallback(() => {
    setViewport(fitViewportToNodes(nodes, canvasRef.current))
  }, [nodes])

  const handleComparisonUndo = useCallback(() => {
    comparisonActionsRef.current?.undo()
  }, [])

  const handleComparisonRedo = useCallback(() => {
    comparisonActionsRef.current?.redo()
  }, [])

  const toggleWorkspaceMaximize = useCallback(() => {
    if (anySidebarOpen) {
      setMaximizeRestore({
        leftSidebarOpen,
        compactLeftRailOpen,
        rightSidebarOpen,
        structuresOpen,
      })
      setLeftSidebarOpen(false)
      setCompactLeftRailOpen(false)
      setRightSidebarOpen(false)
      setStructuresOpen(false)
      return
    }
    if (!maximizeRestore) return
    setLeftSidebarOpen(maximizeRestore.leftSidebarOpen)
    setCompactLeftRailOpen(maximizeRestore.compactLeftRailOpen)
    setRightSidebarOpen(maximizeRestore.rightSidebarOpen)
    setStructuresOpen(maximizeRestore.structuresOpen)
    setMaximizeRestore(null)
  }, [
    anySidebarOpen,
    compactLeftRailOpen,
    leftSidebarOpen,
    maximizeRestore,
    rightSidebarOpen,
    setStructuresOpen,
    structuresOpen,
  ])

  const applyAutoLayout = useCallback(() => {
    if (nodes.length === 0) return
    pushEditHistory()
    const nextNodes = autoLayoutFlowNodes(nodes, energyDisplayOptions, edges)
    setNodes(nextNodes)
    setViewport(fitViewportToNodes(nextNodes, canvasRef.current))
  }, [edges, energyDisplayOptions, nodes, pushEditHistory])

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const update = () => setSystemPrefersDark(media.matches)
    update()
    media.addEventListener?.("change", update)
    return () => media.removeEventListener?.("change", update)
  }, [])

  useEffect(() => {
    let disposed = false
    const apply = (state: { isFullScreen?: boolean; isMaximized?: boolean } | undefined) => {
      if (disposed || !state) return
      setDesktopWindowState({
        isFullScreen: Boolean(state.isFullScreen),
        isMaximized: Boolean(state.isMaximized),
      })
    }
    void window.rxncanvasDesktop?.getWindowState?.().then(apply)
    const dispose = window.rxncanvasDesktop?.onWindowStateChanged?.(apply)
    return () => {
      disposed = true
      dispose?.()
    }
  }, [])

  useEffect(() => {
    let disposed = false
    const apply = (preferences: DesktopPreferences) => setDesktopPreferences(normalizeDesktopPreferences(preferences))
    void window.rxncanvasDesktop?.getPreferences?.().then((result) => {
      if (disposed || !result?.preferences) return
      apply(result.preferences)
    })
    const dispose = window.rxncanvasDesktop?.onPreferencesChanged?.((preferences) => {
      if (!disposed) apply(preferences)
    })
    return () => {
      disposed = true
      dispose?.()
    }
  }, [])

  useEffect(() => {
    if (typeof window.localStorage?.setItem === "function") {
      window.localStorage.setItem("rxncanvas-appearance", desktopPreferences.appearance)
    }
  }, [desktopPreferences.appearance])

  useEffect(() => {
    if (typeof window.localStorage?.setItem === "function") {
      window.localStorage.setItem(energyUnitStorageKey, desktopPreferences.energyOutputUnit)
      if (desktopPreferences.energyDecimalPlaces === null) window.localStorage.removeItem(energyDecimalPlacesStorageKey)
      else window.localStorage.setItem(energyDecimalPlacesStorageKey, String(desktopPreferences.energyDecimalPlaces))
    }
  }, [desktopPreferences.energyOutputUnit, desktopPreferences.energyDecimalPlaces])

  useEffect(() => {
    if (typeof window.localStorage?.setItem === "function") {
      window.localStorage.setItem(abbreviateGroupsStorageKey, String(desktopPreferences.abbreviateGroups))
    }
  }, [desktopPreferences.abbreviateGroups])

  useEffect(() => {
    if (!canvasContextMenu) return
    const closeOnScroll = () => setCanvasContextMenu(null)
    window.addEventListener("scroll", closeOnScroll, true)
    return () => window.removeEventListener("scroll", closeOnScroll, true)
  }, [canvasContextMenu])

  const screenToWorld = useCallback(
    (point: Point) => {
      let origin = pointerSurfaceRef.current?.origin
      if (!origin) {
        const rect = canvasRef.current?.getBoundingClientRect()
        origin = { x: rect?.left ?? 0, y: rect?.top ?? 0 }
        if (pointerSurfaceRef.current) pointerSurfaceRef.current.origin = origin
      }
      return worldPointFromClientPoint(point, origin, getViewport())
    },
    [getViewport],
  )

  useEffect(() => {
    const canvas = canvasEditing ? canvasRef.current : null
    if (!canvas) return
    const start = (event: globalThis.PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      // Preview writes must not be followed by a layout read on every frame.
      pointerSurfaceRef.current = { pointerId: event.pointerId, origin: { x: rect.left, y: rect.top } }
    }
    const finish = (event: globalThis.PointerEvent) => {
      if (pointerSurfaceRef.current?.pointerId === event.pointerId) pointerSurfaceRef.current = null
    }
    const invalidate = () => {
      if (pointerSurfaceRef.current) pointerSurfaceRef.current.origin = null
    }
    canvas.addEventListener("pointerdown", start, true)
    window.addEventListener("pointerup", finish, true)
    window.addEventListener("pointercancel", finish, true)
    window.addEventListener("resize", invalidate)
    window.addEventListener("scroll", invalidate, true)
    return () => {
      canvas.removeEventListener("pointerdown", start, true)
      window.removeEventListener("pointerup", finish, true)
      window.removeEventListener("pointercancel", finish, true)
      window.removeEventListener("resize", invalidate)
      window.removeEventListener("scroll", invalidate, true)
      pointerSurfaceRef.current = null
    }
  }, [activeProjectId, activeCanvasTabId, canvasEditing])

  useEffect(() => subscribeCanvasWheel({
    canvas: canvasEditing ? canvasRef.current : null,
    setViewport,
    getViewport,
    previewViewport: previewCanvasViewport,
    finishPreview: finishCanvasViewportPreview,
  }), [activeProjectId, activeCanvasTabId, finishCanvasViewportPreview, getViewport, previewCanvasViewport, canvasEditing])

  const handleCanvasPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (tool === "text") {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const position = screenToWorld({ x: event.clientX, y: event.clientY })
        const id = createCanvasAnnotationId("text")
        pushEditHistory()
        setAnnotations((current) => [
          ...current,
          {
            id,
            type: "text",
            position,
            text: "",
          },
        ])
        setEditingAnnotationId(id)
        return
      }
      handleCanvasPointerDownAction({
        event,
        connectionDraft,
        barrierDraft,
        tool,
        viewport,
        screenToWorld,
        appStateSetters,
      })
    },
    [appStateSetters, barrierDraft, connectionDraft, pushEditHistory, screenToWorld, tool, viewport],
  )

  const handleNodePointerDown = useCallback(
    (event: PointerEvent<HTMLElement>, node: FlowNode) => {
      startNodeDragPreview(node.id, event.currentTarget)
      handleNodePointerDownAction({
        event,
        node,
        currentSelection: {
          nodeIds: selectedNodeIds,
          edgeIds: selectedEdgeIds,
          barrierIds: selectedBarrierIds,
        },
        nodes,
        edges,
        barriers,
        annotations,
        reservedIds: projectGraphIds,
        screenToWorld,
        appStateSetters,
        pushEditHistory,
        copyModifier: isMacCopyDragPlatform ? event.altKey : event.ctrlKey,
      })
    },
    [
      appStateSetters,
      annotations,
      barriers,
      startNodeDragPreview,
      edges,
      isMacCopyDragPlatform,
      nodes,
      projectGraphIds,
      pushEditHistory,
      screenToWorld,
      selectedBarrierIds,
      selectedEdgeIds,
      selectedNodeIds,
    ],
  )

  const handleNodeResizePointerDown = useCallback((event: PointerEvent<HTMLElement>, node: FlowNode) => {
    if (event.button !== 0) return
    nodeResizeCleanupRef.current?.()
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture?.(event.pointerId)

    const pointerId = event.pointerId
    const startWorld = screenToWorld({ x: event.clientX, y: event.clientY })
    const originSize = flowNodeSize(node)
    startNodeResizePreview(node.id, event.currentTarget.closest<HTMLElement>("[data-flow-node-id]"))
    const snapshot: CanvasEditSnapshot = {
      ...currentEditSnapshot(),
      selectedNodeIds: [node.id],
      selectedEdgeIds: [],
      selectedBarrierIds: [],
    }

    applyCanvasSelectionState(appStateSetters, {
      nodeIds: [node.id],
      edgeIds: [],
      barrierIds: [],
    })
    appStateSetters.setInspectorMode("inspector")

    const updateSizeFromPointer = (pointerEvent: globalThis.PointerEvent, snap = false) => {
      const currentWorld = screenToWorld({ x: pointerEvent.clientX, y: pointerEvent.clientY })
      const nextSize = resizedNodeSize(originSize, startWorld, currentWorld, snap)
      previewNodeSize(node.id, nextSize)
      return nextSize
    }

    const cleanup = () => {
      window.removeEventListener("pointermove", handlePointerMove)
      window.removeEventListener("pointerup", handlePointerUp)
      window.removeEventListener("pointercancel", handlePointerCancel)
      nodeResizeCleanupRef.current = null
      clearDragPreview()
    }

    const handlePointerMove = (pointerEvent: globalThis.PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return
      pointerEvent.preventDefault()
      updateSizeFromPointer(pointerEvent)
    }

    const handlePointerUp = (pointerEvent: globalThis.PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return
      pointerEvent.preventDefault()
      const finalSize = updateSizeFromPointer(pointerEvent, true)
      if (nodeSizeChanged(snapshot, node.id, finalSize)) pushEditHistory(snapshot)
      setNodes((current) => applyNodeSize(current, node.id, finalSize))
      cleanup()
    }

    const handlePointerCancel = (pointerEvent: globalThis.PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return
      previewNodeSize(node.id, originSize)
      cleanup()
      setNodes((current) => applyNodeSize(current, node.id, originSize))
    }

    nodeResizeCleanupRef.current = cleanup
    window.addEventListener("pointermove", handlePointerMove)
    window.addEventListener("pointerup", handlePointerUp)
    window.addEventListener("pointercancel", handlePointerCancel)
  }, [appStateSetters, clearDragPreview, currentEditSnapshot, previewNodeSize, pushEditHistory, screenToWorld, startNodeResizePreview])

  const applyPointerMovePayload = useCallback((payload: { pointerId: number; clientX: number; clientY: number }) => {
    handlePointerMoveAction({
      pointerId: payload.pointerId,
      clientX: payload.clientX,
      clientY: payload.clientY,
      connectionDraft,
      barrierDraft,
      dragState,
      nodes,
      edges,
      connectionSnapRadiusWorld: connectionSnapRadiusPx / viewport.zoom,
      viewport,
      screenToWorld,
      appStateSetters,
      dragPreview: {
        previewViewport: previewCanvasViewport,
        previewNodePosition,
      },
    })
  }, [appStateSetters, barrierDraft, connectionDraft, dragState, edges, nodes, previewCanvasViewport, previewNodePosition, screenToWorld, viewport])

  const flushPointerMove = useCallback(() => {
    pointerMoveFrameRef.current = null
    const payload = pendingPointerMoveRef.current
    if (!payload) return
    pendingPointerMoveRef.current = null
    applyPointerMovePayload(payload)
  }, [applyPointerMovePayload])

  const cancelScheduledPointerMove = useCallback(() => {
    if (pointerMoveFrameRef.current !== null) window.cancelAnimationFrame(pointerMoveFrameRef.current)
    pointerMoveFrameRef.current = null
    pendingPointerMoveRef.current = null
  }, [])

  const flushScheduledPointerMoveNow = useCallback(() => {
    if (pointerMoveFrameRef.current !== null) window.cancelAnimationFrame(pointerMoveFrameRef.current)
    pointerMoveFrameRef.current = null
    const payload = pendingPointerMoveRef.current
    pendingPointerMoveRef.current = null
    if (payload) applyPointerMovePayload(payload)
  }, [applyPointerMovePayload])

  useEffect(() => () => {
    cancelScheduledPointerMove()
    nodeResizeCleanupRef.current?.()
    clearDragPreview()
  }, [activeProjectId, activeCanvasTabId, cancelScheduledPointerMove, clearDragPreview])

  const handlePointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (!dragState && !connectionDraft && !barrierDraft) return
      pendingPointerMoveRef.current = {
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
      }
      if (pointerMoveFrameRef.current !== null) return
      pointerMoveFrameRef.current = window.requestAnimationFrame(flushPointerMove)
    },
    [barrierDraft, connectionDraft, dragState, flushPointerMove],
  )

  const finishConnectionDraftAtClientPoint = useCallback((pointerId: number, clientX: number, clientY: number) => {
    return finishConnectionDraftAtClientPointAction({
      pointerId,
      clientX,
      clientY,
      connectionDraft,
      nodes,
      releasePoint: screenToWorld({ x: clientX, y: clientY }),
      connectionSnapRadiusWorld: connectionSnapRadiusPx / viewport.zoom,
      nodeIdSet,
      edges,
      appStateSetters,
      pushEditHistory,
    })
  }, [appStateSetters, connectionDraft, edges, nodeIdSet, nodes, pushEditHistory, screenToWorld, viewport.zoom])

  const endDrag = useCallback((event: PointerEvent<HTMLDivElement>) => {
    flushScheduledPointerMoveNow()
    if (dragState?.kind === "pan" && dragState.pointerId === event.pointerId) {
      setViewport((current) => pannedViewportFromDrag(current, dragState, { x: event.clientX, y: event.clientY }))
    }
    endCanvasPointerAction({
      event,
      dragState,
      connectionDraft,
      barrierDraft,
      nodes,
      edges,
      barriers,
      selection: {
        nodeIds: selectedNodeIds,
        edgeIds: selectedEdgeIds,
        barrierIds: selectedBarrierIds,
      },
      nodeIdSet,
      screenToWorld,
      finishConnectionDraftAtClientPoint,
      barrierSnapRadiusWorld: connectionSnapRadiusPx / viewport.zoom,
      appStateSetters,
      pushEditHistory,
    })
    clearDragPreview()
  }, [
    appStateSetters,
    barrierDraft,
    barriers,
    clearDragPreview,
    connectionDraft,
    dragState,
    edges,
    finishConnectionDraftAtClientPoint,
    flushScheduledPointerMoveNow,
    nodeIdSet,
    nodes,
    pushEditHistory,
    screenToWorld,
    viewport.zoom,
    selectedBarrierIds,
    selectedEdgeIds,
    selectedNodeIds,
  ])

  useEffect(() => subscribeConnectionDraftPointer({
    draft: connectionDraft,
    nodes,
    edges,
    snapRadiusWorld: connectionSnapRadiusPx / viewport.zoom,
    screenToWorld,
    setConnectionDraft,
    finishConnectionDraftAtClientPoint,
  }), [connectionDraft, edges, finishConnectionDraftAtClientPoint, nodes, screenToWorld, viewport.zoom])

  useLayoutEffect(() => {
    if (typeof document === "undefined") return
    document.documentElement.style.setProperty("color-scheme", theme)
    document.documentElement.classList.toggle("theme-dark", theme === "dark")
    return () => document.documentElement.classList.remove("theme-dark")
  }, [theme])

  const startConnection = useCallback((event: PointerEvent<HTMLElement | SVGElement>, sourceId: string, pathEdgeId?: string) => {
    startConnectionAction({
      event,
      sourceId,
      pathEdgeId,
      screenToWorld,
      appStateSetters,
    })
  }, [appStateSetters, screenToWorld])

  const startBarrierAnnotation = useCallback((event: PointerEvent<HTMLElement>, sourceId: string) => {
    startBarrierAnnotationAction({
      event,
      sourceId,
      screenToWorld,
      appStateSetters,
    })
  }, [appStateSetters, screenToWorld])

  const completeConnectionToNode = useCallback((event: PointerEvent<HTMLElement>, targetId: string) => {
    completeConnectionToNodeAction({
      event,
      targetId,
      connectionDraft,
      nodes,
      edges,
      appStateSetters,
      pushEditHistory,
    })
  }, [appStateSetters, connectionDraft, edges, nodes, pushEditHistory])

  const startKeyboardConnection = useCallback((sourceId: string) => {
    const transition = keyboardConnectionSourceTransition(keyboardEdgeSourceId, sourceId)
    setKeyboardEdgeSourceId(transition.keyboardEdgeSourceId)
    applyCanvasSelection(transition.selection)
    setInspectorMode(transition.inspectorMode)
  }, [applyCanvasSelection, keyboardEdgeSourceId])

  const createProject = useCallback((projectLabel?: string) => {
    const transition = createProjectAction({
      projects,
      workspaces: projectWorkspaces,
      activeProjectId,
      currentSnapshot: currentProjectWorkspaceSnapshot(),
      emptyViewport: defaultCanvasViewport(canvasRef.current),
      projectLabel,
      now: Date.now(),
    })
    const emptySnapshot = transition.activeSnapshot
    return createStoredProject({
      project: transition.project, files: emptySnapshot.files,
      canvases: emptySnapshot.canvases, activeCanvasId: emptySnapshot.activeCanvasId,
    }).then(() => {
      if (appDisposedRef.current) return false
      applyProjectTransition(transition)
      return true
    }).catch((error: unknown) => {
      setProjectValidation(projectCreationFailureValidation(error))
      return false
    })
  }, [activeProjectId, applyProjectTransition, currentProjectWorkspaceSnapshot, projectWorkspaces, projects, rememberProjectDirectory])

  const openProject = useCallback((projectId: string) => {
    const transition = openProjectAction({
      workspaces: projectWorkspaces,
      activeProjectId,
      targetProjectId: projectId,
      currentSnapshot: currentProjectWorkspaceSnapshot(),
      emptyViewport: defaultCanvasViewport(canvasRef.current),
    })
    if (transition) applyProjectTransition(transition)
  }, [activeProjectId, applyProjectTransition, currentProjectWorkspaceSnapshot, projectWorkspaces])

  const deleteProject = useCallback(async (projectId: string) => {
    if (projectForgetInFlightRef.current.has(projectId)) return
    if (!await savingRef.current?.guardProjects([projectId])) return
    const project = projects.find((item) => item.id === projectId)
    const projectDirectory = projectDirectoriesRef.current[projectId] ?? null
    const applyRemoval = () => {
      const latestState = projectRestoreStateRef.current ?? {
        projects,
        workspaces: projectWorkspaces,
        activeProjectId,
        activeSnapshot: currentProjectWorkspaceSnapshot(),
      }
      const action = deleteProjectAction({
        projects: latestState.projects,
        workspaces: latestState.workspaces,
        activeProjectId: latestState.activeProjectId,
        deletedProjectId: projectId,
        currentSnapshot: latestState.activeSnapshot,
        emptyViewport: defaultCanvasViewport(canvasRef.current),
      })
      savingRef.current?.forget(projectId)
      forgetViews(projectId)
      projectLifecycleGenerationRef.current.set(
        projectId,
        (projectLifecycleGenerationRef.current.get(projectId) ?? 0) + 1,
      )
      rememberProjectDirectory(projectId, null)
      if (action.kind === "activate") {
        applyProjectTransition(action.transition)
        return
      }
      if (action.kind === "delete-inactive") {
        setProjects(action.projects)
        setProjectWorkspaces(action.workspaces)
        setProjectValidation(null)
      }
    }
    if (!window.rxncanvasDesktop?.forgetProject) {
      applyRemoval()
      return
    }
    projectForgetInFlightRef.current.add(projectId)
    void forgetProjectInRuntime({
      desktopApi: window.rxncanvasDesktop,
      projectId,
      projectDirectory,
    }).then((forgotten) => {
      if (forgotten) {
        applyRemoval()
        return
      }
      savingRef.current?.cancelClose(projectId)
      setProjectValidation(projectForgetFailureValidation(project?.label ?? projectId))
    }).finally(() => {
      projectForgetInFlightRef.current.delete(projectId)
    })
  }, [activeProjectId, applyProjectTransition, currentProjectWorkspaceSnapshot, forgetViews, projectWorkspaces, projects, rememberProjectDirectory])

  const stageSourceFiles = useCallback(async (
    importedFiles: ImportSourceFile[],
    options: StageSourceFilesOptions = {},
    snapshotOverride?: ProjectWorkspaceSnapshot,
  ) => {
    const currentSnapshot = snapshotOverride ?? currentProjectWorkspaceSnapshot()
    const activeCanvas = activeCanvasSnapshot(currentSnapshot)
    await stageCurrentProjectSourceFilesAction({
      importedFiles,
      options,
      canvas: canvasRef.current,
      viewport,
      currentSnapshot,
      viewMode,
      registerImportCandidates: window.rxncanvasDesktop?.registerImportCandidates,
      appStateSetters,
      pushEditHistory: snapshotOverride
        ? () => pushEditHistory(canvasEditSnapshot(
            activeCanvas.nodes,
            activeCanvas.edges,
            activeCanvas.barriers,
            activeCanvas.selectedNodeIds,
            activeCanvas.selectedEdgeIds,
            activeCanvas.selectedBarrierIds,
            activeCanvas.annotations ?? [],
          ))
        : pushEditHistory,
      setCandidateReview,
    })
  }, [appStateSetters, currentProjectWorkspaceSnapshot, pushEditHistory, viewMode, viewport])

  const stageSourceFilesForProject = useCallback(async (
    projectId: string,
    importedFiles: ImportSourceFile[],
    options: StageSourceFilesOptions = {},
  ) => {
    const latestState = projectRestoreStateRef.current ?? {
      projects,
      workspaces: projectWorkspaces,
      activeProjectId,
      activeSnapshot: currentProjectWorkspaceSnapshot(),
    }
    await stageSourceFilesForProjectAction({
      projectId,
      importedFiles,
      options,
      activeProjectId: latestState.activeProjectId,
      projects: latestState.projects,
      workspaces: latestState.workspaces,
      currentSnapshot: latestState.activeSnapshot,
      emptyViewport: defaultCanvasViewport(canvasRef.current),
      canvas: canvasRef.current,
      registerImportCandidates: window.rxncanvasDesktop?.registerImportCandidates,
      stageCurrentProjectSourceFiles: stageSourceFiles,
      applyProjectTransition,
      applyDeferredProjectWorkspace,
      setCandidateReview,
    })
  }, [
    activeProjectId,
    applyDeferredProjectWorkspace,
    applyProjectTransition,
    currentProjectWorkspaceSnapshot,
    projectWorkspaces,
    projects,
    stageSourceFiles,
  ])
  useEffect(() => {
    stageSourceFilesForProjectRef.current = stageSourceFilesForProject
  }, [stageSourceFilesForProject])

  useEffect(() => {
    appDisposedRef.current = false
    return () => {
      appDisposedRef.current = true
      for (const batcher of desktopImportFrameBatchersRef.current) batcher.cancel()
      desktopImportFrameBatchersRef.current.clear()
      autosaveImportDepthRef.current.clear()
    }
  }, [])

  const removePendingImportFile = useCallback((projectId: string, ...removedFiles: ImportSourceFile[]) => {
    const rollbackTargets = removedFiles.filter(Boolean)
    if (rollbackTargets.length === 0) return
    const shouldRemove = (file: SourceFile) => rollbackTargets.some((target) => shouldRemoveFailedDesktopImportFile(file, target))
    if (projectId === activeProjectIdRef.current) {
      setFiles((current) => {
        const next = current.filter((file) => !shouldRemove(file))
        return next.length === current.length ? current : next
      })
    } else {
      setProjectWorkspaces((current) => {
        const workspace = current[projectId]
        if (!workspace) return current
        const nextFiles = workspace.files.filter((file) => !shouldRemove(file))
        if (nextFiles.length === workspace.files.length) return current
        const next = {
          ...current,
          [projectId]: {
            ...workspace,
            files: nextFiles,
          },
        }
        const latestState = projectRestoreStateRef.current
        if (latestState) {
          projectRestoreStateRef.current = { ...latestState, workspaces: next }
        }
        return next
      })
    }
    if (activeProjectIdRef.current === projectId) {
      const rollbackIds = new Set(rollbackTargets.map((file) => file.id))
      setSelectedFileIds((current) => current.filter((id) => !rollbackIds.has(id)))
      setSelectedFileId((current) => current && rollbackIds.has(current) ? null : current)
      setLastSelectedFileId((current) => current && rollbackIds.has(current) ? null : current)
      setInspectorMode("inspector")
    }
  }, [])

  const runImportParseJob = useCallback((
    projectId: string,
    importedFiles: ImportSourceFile[],
    options: StageSourceFilesOptions = {},
    rawFiles: File[] = [],
    releaseAutosaveImportGate?: () => void,
  ) => {
    const desktopApi = window.rxncanvasDesktop
    if (importedFiles.length === 0) return
    const releaseGate = releaseAutosaveImportGate ?? beginAutosaveImportGate(projectId)
    const autoRegister = options.autoRegister === true
    const projectFiles = projectId === activeProjectId
      ? currentProjectWorkspaceSnapshot().files
      : projectWorkspaces[projectId]?.files ?? []
    const projectDirectory = projectDirectoriesRef.current[projectId] ?? null
    const replacementPlan = desktopImportFilesWithProjectTargets(importedFiles, projectFiles, projectDirectory)
    let frameBatcher: AnimationFrameBatcher<ImportSourceFile> | null = null
    if (!autoRegister) {
      const completedFilesById = new Map<string, ImportSourceFile>()
      frameBatcher = createAnimationFrameBatcher({
        onFlush: async (parsedFiles, lastQueuedFile) => {
          const currentBatcher = frameBatcher
          if (!currentBatcher || !desktopImportFrameBatchersRef.current.has(currentBatcher)) return
          await (stageSourceFilesForProjectRef.current ?? stageSourceFilesForProject)(
            projectId,
            accumulatedDesktopImportFiles(completedFilesById, parsedFiles),
            {
              ...options,
              fileMode: "update",
              autoRegister: false,
              activateProject: false,
            },
          )
          if (!desktopImportFrameBatchersRef.current.has(currentBatcher)) return
          if (activeProjectIdRef.current !== projectId) return
          const selectedFileId = lastQueuedFile.id
          setSelectedFileIds([selectedFileId])
          setSelectedFileId(selectedFileId)
          setLastSelectedFileId(selectedFileId)
        },
      })
      desktopImportFrameBatchersRef.current.add(frameBatcher)
    }

    const parseJob = parsedImportSourceFiles({
      desktopApi,
      projectId,
      projectDirectory,
      importedFiles: replacementPlan.files,
      rawFiles,
      onFileParsed: async (parsedFile, index) => {
        if (appDisposedRef.current) return
        const replacementTarget = replacementPlan.replacementsByImportId.get(parsedFile.id)
        const restoreReplacementSelection = () => {
          if (!replacementTarget || activeProjectIdRef.current !== projectId) return
          setSelectedFileIds((current) => Array.from(new Set(current.map((id) => (
            id === parsedFile.id ? replacementTarget.fileId : id
          )))))
          setSelectedFileId((current) => current === parsedFile.id ? replacementTarget.fileId : current)
          setLastSelectedFileId((current) => current === parsedFile.id ? replacementTarget.fileId : current)
        }
        if (desktopApi && desktopImportFailureShouldRemovePlaceholder(parsedFile)) {
          if (!frameBatcher) {
            restoreReplacementSelection()
            removePendingImportFile(projectId, parsedFile, importedFiles[index] ?? parsedFile)
            return
          }
          const currentBatcher = frameBatcher
          try {
            await currentBatcher.flush()
          } finally {
            if (desktopImportFrameBatchersRef.current.has(currentBatcher)) {
              restoreReplacementSelection()
              removePendingImportFile(projectId, parsedFile, importedFiles[index] ?? parsedFile)
            }
          }
          return
        }
        let resolvedFile = desktopImportFileWithReplacementIdentity(
          parsedFile,
          replacementTarget,
        )
        if (resolvedFile.parse?.parsed && !desktopImportParseRejectionWarning(resolvedFile)) {
          resolvedFile = await stageStoredSource(projectId, resolvedFile, desktopApi ? undefined : rawFiles[index])
        }
        if (frameBatcher) {
          frameBatcher.enqueue(resolvedFile, index)
          return
        }
        await (stageSourceFilesForProjectRef.current ?? stageSourceFilesForProject)(projectId, [resolvedFile], {
          ...options,
          fileMode: "update",
          autoRegister: true,
          activateProject: false,
        })
      },
    })

    void (async () => {
      try {
        const parsedFiles = await parseJob
        await frameBatcher?.flush()
        if (appDisposedRef.current) return
        const entries = importIssueDialogEntries(parsedFiles)
        if (entries.length > 0) {
          const issue = {
            title: entries.some((entry) => entry.code === "unsupported_format") ? "Unsupported import format" : "Import failed",
            entries,
          }
          if (desktopApi?.showImportIssues) {
            void desktopApi.showImportIssues(issue).catch(() => {
              if (!appDisposedRef.current) setImportIssueDialog(issue)
            })
            return
          }
          setImportIssueDialog(issue)
        }
      } catch (error: unknown) {
        let reportedError = error
        if (frameBatcher) {
          try {
            await frameBatcher.flush()
          } catch (flushError: unknown) {
            reportedError = flushError
          }
        }
        if (appDisposedRef.current) return
        setProjectValidation({
          valid: true,
          summary: {},
          issues: [{
            severity: "warning",
            code: "import_parse_failed",
            message: reportedError instanceof Error ? reportedError.message : "The Python parser could not finish this import job.",
          }],
        })
      } finally {
        if (frameBatcher) {
          frameBatcher.cancel()
          desktopImportFrameBatchersRef.current.delete(frameBatcher)
        }
        releaseGate()
      }
    })()
  }, [activeProjectId, beginAutosaveImportGate, currentProjectWorkspaceSnapshot, projectWorkspaces, removePendingImportFile, stageSourceFilesForProject])

  const reviewCandidatesForFile = useCallback((fileId: string) => {
    reviewCandidatesForFileAction({
      files,
      fileId,
      canvas: canvasRef.current,
      viewport,
      appStateSetters,
      setCandidateReview,
    })
  }, [appStateSetters, files, viewport])

  const showNodeSourceDetails = useCallback((nodeId: string) => {
    const selection = nodeSourceDetailsSelection({ nodes, files, nodeId })
    if (!selection) return
    applyNodeSourceDetailsSelectionState(appStateSetters, selection)
    setCanvasRightTab("source")
  }, [appStateSetters, files, nodes])

  const toggleCandidateSelection = useCallback((key: string) => {
    setCandidateReview((current) => toggleCandidateReviewSelectionAction(current, key))
  }, [])

  const closeCandidateReview = useCallback(() => {
    setCandidateReview(null)
  }, [])

  const registerCandidateReview = useCallback(async (mode: "selected" | "all") => {
    await registerCandidateReviewAction({
      mode,
      candidateReview,
      candidateRegisterBusy,
      registerImportCandidates: window.rxncanvasDesktop?.registerImportCandidates,
      currentSnapshot: currentProjectWorkspaceSnapshot(),
      appStateSetters,
      pushEditHistory,
      setCandidateRegisterBusy,
    })
  }, [appStateSetters, candidateRegisterBusy, candidateReview, currentProjectWorkspaceSnapshot, pushEditHistory])

  const importFiles = useCallback(async (fileList: FileList | File[], projectId = activeProjectId) => {
    if (!projectId) return
    const rawFiles = Array.from(fileList)
    const desktopApi = window.rxncanvasDesktop
    const projectFiles = projectId === activeProjectId
      ? currentProjectWorkspaceSnapshot().files
      : projectWorkspaces[projectId]?.files ?? []
    const projectDirectory = projectDirectoriesRef.current[projectId] ?? null
    const releaseAutosaveImportGate = { current: null as (() => void) | null }
    let gateTransferred = false
    try {
      const importedFiles = await importFilesForProjectAction({
        fileList: rawFiles,
        projectId,
        stageSourceFilesForProject,
        prepareFile: desktopApi
          ? (file) => {
              const sourcePath = desktopSourceFilePathForRawFile(desktopApi, file)
              return sourcePath ? { sourcePath } : undefined
            }
          : undefined,
        prepareImportedFiles: desktopApi
          ? (files) => desktopImportFilesWithProjectTargets(files, projectFiles, projectDirectory).files
          : undefined,
        stageOptions: {
          autoRegister: false,
        },
        beforeStage: () => {
          releaseAutosaveImportGate.current = beginAutosaveImportGate(projectId)
        },
      })
      if (importedFiles.length === 0) return
      const releaseGate = releaseAutosaveImportGate.current ?? beginAutosaveImportGate(projectId)
      runImportParseJob(projectId, importedFiles, { autoRegister: false }, rawFiles, releaseGate)
      gateTransferred = true
    } finally {
      if (!gateTransferred) releaseAutosaveImportGate.current?.()
    }
  }, [activeProjectId, beginAutosaveImportGate, currentProjectWorkspaceSnapshot, projectWorkspaces, runImportParseJob, stageSourceFilesForProject])

  const updateTextAnnotation = useCallback((annotationId: string, text: string) => {
    const nextText = text.trim()
    setAnnotations((current) => current.map((annotation) => (
      annotation.id === annotationId && annotation.type === "text"
        ? { ...annotation, text: nextText }
        : annotation
    )))
    setEditingAnnotationId(null)
  }, [])

  const deleteAnnotation = useCallback((annotationId: string) => {
    setAnnotations((current) => current.filter((annotation) => annotation.id !== annotationId))
    setEditingAnnotationId((current) => current === annotationId ? null : current)
  }, [])

  const beginImageInsert = useCallback((layer: AnnotationLayer): AnnotationInsertTarget | null => {
    const projectId = activeProjectIdRef.current
    if (!projectId) return null
    return {
      projectId,
      canvasId: activeCanvasTabIdRef.current,
      layer,
      lifecycleGeneration: projectLifecycleGenerationRef.current.get(projectId) ?? 0,
    }
  }, [])

  /** Records the pre-insert comparison annotations on the target canvas presentation so its own undo still works. */
  const seedComparisonHistory = useCallback((target: AnnotationInsertTarget, previous: CanvasAnnotation[]) => {
    if (target.layer !== "comparison") return
    const presentation = comparisonFor(target.projectId, target.canvasId)
    presentation.current.history = {
      past: appendCanvasEditHistory(presentation.current.history?.past ?? [], {
        annotations: cloneCanvasAnnotations(previous),
        selectedAnnotationId: presentation.current.selectedAnnotationId ?? null,
      }),
      future: [],
    }
  }, [comparisonFor])

  const commitImageInsert = useCallback((target: AnnotationInsertTarget, images: CanvasAnnotation[]) => {
    if (images.length === 0 || appDisposedRef.current) return false
    if ((projectLifecycleGenerationRef.current.get(target.projectId) ?? 0) !== target.lifecycleGeneration) return false
    if (activeProjectIdRef.current === target.projectId && activeCanvasTabIdRef.current === target.canvasId) {
      if (target.layer === "comparison") {
        const append = comparisonActionsRef.current?.appendImages
        if (append) return append(images)
        seedComparisonHistory(target, comparisonAnnotationsRef.current)
        setComparisonAnnotations((current) => [...current, ...images])
        return true
      }
      pushEditHistory()
      setAnnotations((current) => [...current, ...images])
      return true
    }
    if (activeProjectIdRef.current === target.projectId) {
      const targetTab = canvasTabsRef.current.find((tab) => tab.id === target.canvasId)
      if (!targetTab?.snapshot) return false
      seedComparisonHistory(target, targetTab.snapshot.comparisonAnnotations ?? [])
      setCanvasTabs((current) => current.map((tab) => (tab.id === target.canvasId && tab.snapshot
        ? { ...tab, snapshot: withAppendedAnnotations(tab.snapshot, target.layer, images) }
        : tab)))
      return true
    }
    const targetWorkspace = projectWorkspacesRef.current[target.projectId]
    const targetCanvas = targetWorkspace?.canvases.find((canvas) => canvas.id === target.canvasId)
    if (!targetWorkspace || !targetCanvas) return false
    seedComparisonHistory(target, targetCanvas.comparisonAnnotations ?? [])
    setProjectWorkspaces((current) => {
      const workspace = current[target.projectId]
      if (!workspace) return current
      const canvases = insertAnnotationsIntoCanvases(workspace.canvases, target.canvasId, target.layer, images)
      if (!canvases) return current
      // The active canvas is mirrored at the workspace root, so both copies must agree.
      const next = workspace.activeCanvasId === target.canvasId
        ? withAppendedAnnotations({ ...workspace, canvases }, target.layer, images)
        : { ...workspace, canvases }
      return { ...current, [target.projectId]: next }
    })
    return true
  }, [pushEditHistory, seedComparisonHistory])

  const readImagesForTarget = useCallback(async (
    target: AnnotationInsertTarget,
    imageFiles: File[],
    center: Point,
  ) => {
    const prefix = target.layer === "comparison" ? "cmp-image" : "image"
    const images = (await Promise.all(imageFiles.map(async (file, index) => {
      const created = await imageAnnotationFromFile(file, {
        x: center.x + index * 28,
        y: center.y + index * 28,
      })
      return created ? { ...created, id: createCanvasAnnotationId(prefix) } : null
    }))).filter((item): item is Extract<CanvasAnnotation, { type: "image" }> => Boolean(item))
    return commitImageInsert(target, images) ? images : []
  }, [commitImageInsert])

  const addImageAnnotations = useCallback(async (imageFiles: File[], center?: Point) => {
    const target = beginImageInsert("canvas")
    if (!target) return false
    const filesToInsert = imageFiles.filter(isCanvasImageFile)
    if (filesToInsert.length === 0) return false
    const canvas = canvasRef.current
    const rect = canvas?.getBoundingClientRect()
    const viewportCenter = center ?? screenToWorld({
      x: (rect?.left ?? 0) + (rect?.width ?? fallbackCanvasSize.width) / 2,
      y: (rect?.top ?? 0) + (rect?.height ?? fallbackCanvasSize.height) / 2,
    })
    const added = await readImagesForTarget(target, filesToInsert, viewportCenter)
    if (added.length === 0) return false
    lastImagePasteAtRef.current = Date.now()
    return true
  }, [beginImageInsert, readImagesForTarget, screenToWorld])

  const handleCanvasRawFileDrop = useCallback(async (drop: CanvasRawFileDrop) => {
    if (drop.kind === "external-files") {
      const imageFiles = drop.files.filter(isCanvasImageFile)
      const sourceFiles = drop.files.filter((file) => !isCanvasImageFile(file))
      if (imageFiles.length > 0) await addImageAnnotations(imageFiles, drop.position)
      if (sourceFiles.length === 0) return
      const transition = canvasRawFileDropImportTransition({ ...drop, files: sourceFiles }, files)
      if (!transition || transition.kind !== "external-files") return
      const desktopApi = window.rxncanvasDesktop
      const importedFiles = browserImportSourceFilesFromFiles(transition.files, transition.idPrefix, {
        prepareFile: (file) => {
          const sourcePath = desktopSourceFilePathForRawFile(desktopApi, file)
          return sourcePath ? { sourcePath } : undefined
        },
      })
      const projectTargetedFiles = desktopApi
        ? desktopImportFilesWithProjectTargets(importedFiles, files, projectDirectoriesRef.current[activeProjectId] ?? null).files
        : importedFiles
      const releaseAutosaveImportGate = beginAutosaveImportGate(activeProjectId)
      try {
        await stageSourceFiles(projectTargetedFiles.map(deferredImportPlaceholder), {
          ...transition.options,
          autoRegister: false,
          targetCanvasId: activeCanvasTabId,
        })
        runImportParseJob(activeProjectId, projectTargetedFiles, {
          ...transition.options,
          targetCanvasId: activeCanvasTabId,
        }, sourceFiles, releaseAutosaveImportGate)
      } catch (error) {
        releaseAutosaveImportGate()
        throw error
      }
      return
    }
    const groupFileIds = sourceFileGroupIds(files, drop.fileIds)
    const refreshedSnapshot = currentProjectWorkspaceSnapshot()
    await handleCanvasProjectFileDropAction({
      drop: { ...drop, fileIds: Array.from(groupFileIds) },
      files: refreshedSnapshot.files,
      stageCurrentProjectSourceFiles: (importedFiles, options) => stageSourceFiles(importedFiles, options, refreshedSnapshot),
    })
  }, [
    activeProjectId,
    activeCanvasTabId,
    addImageAnnotations,
    beginAutosaveImportGate,
    currentProjectWorkspaceSnapshot,
    files,
    runImportParseJob,
    stageSourceFiles,
  ])

  const insertImagesInActiveView = useCallback(async (imageFiles: File[]) => {
    if (!comparing) return addImageAnnotations(imageFiles)
    const target = beginImageInsert("comparison")
    if (!target) return false
    const filesToInsert = imageFiles.filter(isCanvasImageFile)
    if (filesToInsert.length === 0) return false
    const center = comparisonActionsRef.current?.plotCenter() ?? { x: 320, y: 220 }
    const added = await readImagesForTarget(target, filesToInsert, center)
    if (added.length === 0) return false
    lastImagePasteAtRef.current = Date.now()
    return true
  }, [addImageAnnotations, beginImageInsert, comparing, readImagesForTarget])

  const pasteImagesFromSystemClipboard = useCallback(async () => {
    if (!activeProjectIdRef.current) return false
    const imageFiles = await imageFilesFromSystemClipboard()
    if (imageFiles.length === 0) return false
    return insertImagesInActiveView(imageFiles)
  }, [insertImagesInActiveView])

  const openImagePicker = useCallback(() => {
    imageInputRef.current?.click()
  }, [])

  const handleImageInputChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const imageFiles = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ""
    if (imageFiles.length === 0) return
    void insertImagesInActiveView(imageFiles)
  }, [insertImagesInActiveView])

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (!activeProjectIdRef.current || (!canvasEditing && !comparing)) return
      if (isEditablePasteTarget(event.target)) return
      const files = imageFilesFromClipboardData(event.clipboardData)
      if (files.length === 0) {
        if (!clipboardMayContainImage(event.clipboardData)) return
        event.preventDefault()
        void pasteImagesFromSystemClipboard()
        return
      }
      event.preventDefault()
      void insertImagesInActiveView(files)
    }
    window.addEventListener("paste", handlePaste)
    return () => window.removeEventListener("paste", handlePaste)
  }, [comparing, insertImagesInActiveView, pasteImagesFromSystemClipboard, canvasEditing])

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (!activeProjectIdRef.current || (!canvasEditing && !comparing)) return
      if (isEditablePasteTarget(event.target)) return
      if (event.key.toLowerCase() !== "v" || (!event.metaKey && !event.ctrlKey)) return
      window.setTimeout(() => {
        if (Date.now() - lastImagePasteAtRef.current < 350) return
        void pasteImagesFromSystemClipboard()
      }, 0)
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [comparing, pasteImagesFromSystemClipboard, canvasEditing])


  const zoomCanvasIn = useCallback(() => {
    setViewport((current) => {
      const rawNext = clamp(current.zoom * 1.12, minCanvasZoom, maxCanvasZoom)
      const next = (current.zoom < 1 - 0.005 && rawNext > 1) || Math.abs(rawNext - 1) < 0.005 ? 1 : rawNext
      return { ...current, zoom: next }
    })
  }, [])

  const zoomCanvasOut = useCallback(() => {
    setViewport((current) => {
      const rawNext = clamp(current.zoom / 1.12, minCanvasZoom, maxCanvasZoom)
      const next = (current.zoom > 1 + 0.005 && rawNext < 1) || Math.abs(rawNext - 1) < 0.005 ? 1 : rawNext
      return { ...current, zoom: next }
    })
  }, [])

  const importDesktopFiles = useCallback(async (projectId = activeProjectId) => {
    const projectFiles = projectId === activeProjectId
      ? currentProjectWorkspaceSnapshot().files
      : projectWorkspaces[projectId]?.files ?? []
    const projectDirectory = projectDirectoriesRef.current[projectId] ?? null
    const releaseAutosaveImportGate = { current: null as (() => void) | null }
    let gateTransferred = false
    try {
      const importedFiles = await importDesktopFilesAction({
        projectId,
        chooseFiles: window.rxncanvasDesktop?.chooseFiles,
        stageSourceFilesForProject,
        prepareImportedFiles: (files) => desktopImportFilesWithProjectTargets(files, projectFiles, projectDirectory).files,
        stageOptions: {
          autoRegister: false,
        },
        beforeStage: () => {
          releaseAutosaveImportGate.current = beginAutosaveImportGate(projectId)
        },
      })
      if (importedFiles.length === 0) return
      const releaseGate = releaseAutosaveImportGate.current ?? beginAutosaveImportGate(projectId)
      runImportParseJob(projectId, importedFiles, { autoRegister: false }, [], releaseGate)
      gateTransferred = true
    } finally {
      if (!gateTransferred) releaseAutosaveImportGate.current?.()
    }
  }, [activeProjectId, beginAutosaveImportGate, currentProjectWorkspaceSnapshot, projectWorkspaces, runImportParseJob, stageSourceFilesForProject])

  const openImportPicker = useCallback((projectId = activeProjectId) => {
    if (!projectId) return
    openImportPickerAction({
      projectId,
      hasDesktopRuntime: Boolean(window.rxncanvasDesktop),
      setPendingImportProjectId: (pendingProjectId) => {
        pendingImportProjectIdRef.current = pendingProjectId
      },
      importDesktopFiles: (targetProjectId) => void importDesktopFiles(targetProjectId),
      openBrowserPicker: () => importInputRef.current?.click(),
    })
  }, [activeProjectId, importDesktopFiles])

  useEffect(() => {
    return window.rxncanvasDesktop?.onMenuImportFiles?.(openImportPicker)
  }, [openImportPicker])

  useEffect(() => {
    if (startupRestorePending) return
    setActiveProjectInRuntime({
      desktopApi: window.rxncanvasDesktop,
      projectId: activeProjectId,
      projectDirectory: projectDirectoriesRef.current[activeProjectId] ?? null,
    })
  }, [activeProjectId, startupRestorePending])

  const restoreProjectPackage = useCallback((
    content: string,
    validation?: ProjectValidationPayload | null,
    options?: RestoreProjectPackageOptions,
  ) => {
    const restoreState = projectRestoreStateRef.current ?? {
      projects,
      workspaces: projectWorkspaces,
      activeProjectId,
      activeSnapshot: currentProjectWorkspaceSnapshot(),
    }
    const openedId = options?.alreadyOpen ? options.projectId : null
    if (openedId && restoreState.projects.some((project) => project.id === openedId)) {
      const existing = openProjectAction({
        workspaces: restoreState.workspaces, activeProjectId: restoreState.activeProjectId,
        targetProjectId: openedId, currentSnapshot: restoreState.activeSnapshot,
        emptyViewport: defaultCanvasViewport(canvasRef.current),
      })
      if (existing) applyProjectTransition(existing)
      return
    }
    const transition = projectPackageRestoreTransitionFromContent({
      content,
      validation,
      projects: restoreState.projects,
      workspaces: restoreState.workspaces,
      activeProjectId: restoreState.activeProjectId,
      currentSnapshot: restoreState.activeSnapshot,
    })
    if (!transition.ok) {
      setProjectValidation(transition.validation)
      return
    }
    rememberProjectDirectory(transition.activeProjectId, options?.projectDirectory)
    savingRef.current?.markOpened(projectSaveInput(transition.projects.find((project) => project.id === transition.activeProjectId)!, transition.activeSnapshot, projectLifecycleGenerationRef.current.get(transition.activeProjectId) ?? 0), options?.filePath)
    projectRestoreStateRef.current = {
      projects: transition.projects,
      workspaces: transition.workspaces,
      activeProjectId: transition.activeProjectId,
      activeSnapshot: transition.activeSnapshot,
    }
    setActiveProjectInRuntime({
      desktopApi: window.rxncanvasDesktop,
      projectId: transition.activeProjectId,
      projectDirectory: options?.projectDirectory,
    })
    applyProjectTransition(transition)
  }, [activeProjectId, applyProjectTransition, currentProjectWorkspaceSnapshot, projectWorkspaces, projects, rememberProjectDirectory])
  const restoreStartupProjectPackages = useCallback<RestoreStartupProjectPackagesHandler>((payloads) => {
    let restoreState = projectRestoreStateRef.current ?? {
      projects,
      workspaces: projectWorkspaces,
      activeProjectId,
      activeSnapshot: currentProjectWorkspaceSnapshot(),
    }
    let finalTransition: Extract<ProjectPackageRestoreTransition, { ok: true }> | null = null
    let finalValidation: ProjectValidationPayload | null | undefined

    for (const payload of payloads) {
      const transition = projectPackageRestoreTransitionFromContent({
        content: payload.content,
        validation: payload.validation,
        projects: restoreState.projects,
        workspaces: restoreState.workspaces,
        activeProjectId: restoreState.activeProjectId,
        currentSnapshot: restoreState.activeSnapshot,
      })
      finalValidation = transition.validation
      if (!transition.ok) continue

      rememberProjectDirectory(transition.activeProjectId, payload.projectDirectory)
      savingRef.current?.markOpened(projectSaveInput(transition.projects.find((project) => project.id === transition.activeProjectId)!, transition.activeSnapshot, projectLifecycleGenerationRef.current.get(transition.activeProjectId) ?? 0), payload.filePath)
      restoreState = {
        projects: transition.projects,
        workspaces: transition.workspaces,
        activeProjectId: transition.activeProjectId,
        activeSnapshot: transition.activeSnapshot,
      }
      finalTransition = transition
    }

    if (!finalTransition) {
      if (finalValidation !== undefined) setProjectValidation(finalValidation)
      return
    }
    projectRestoreStateRef.current = restoreState
    applyProjectTransition({
      ...finalTransition,
      validation: finalValidation,
    })
  }, [activeProjectId, applyProjectTransition, currentProjectWorkspaceSnapshot, projectWorkspaces, projects, rememberProjectDirectory])
  restoreStartupProjectPackagesRef.current = restoreStartupProjectPackages

  const handleProjectInputChange = useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ""
    if (!file) return
    if (file.size > maxBrowserProjectPackageBytes) {
      setProjectValidation({
        valid: false,
        summary: { size: file.size, maxSize: maxBrowserProjectPackageBytes },
        issues: [{
          severity: "error",
          code: "project_package_too_large",
          message: `Project package is too large (${file.size} bytes; maximum ${maxBrowserProjectPackageBytes} bytes).`,
        }],
      })
      return
    }
    try {
      restoreProjectPackage(await openBrowserProjectArchive(file), null, { filePath: file.name })
    } catch (error) {
      setProjectValidation({ valid: false, summary: {}, issues: [{ severity: "error", code: "project_open_failed", message: error instanceof Error ? error.message : String(error) }] })
    }
  }, [restoreProjectPackage])

  const openProjectPackage = useCallback(async () => {
    try {
      await openProjectPackageFromRuntime({
        desktopApi: window.rxncanvasDesktop,
        projectInput: projectInputRef.current,
        restoreProjectPackage,
      })
    } catch (error) {
      setProjectValidation({ title: "Could not open project", valid: false, summary: {}, issues: [{
        severity: "error", code: "project_open_failed", message: error instanceof Error ? error.message : String(error),
      }] })
    }
  }, [restoreProjectPackage])

  const saveProjectPackage = useCallback(() => {
    void savingRef.current?.save(activeProjectIdRef.current)
  }, [])
  const saveProjectAs = useCallback(() => {
    void savingRef.current?.save(activeProjectIdRef.current, { saveAs: true })
  }, [])

  useEffect(() => subscribeProjectPackageRuntimeMenus({
    desktopApi: window.rxncanvasDesktop,
    openProjectPackage,
    saveProjectPackage,
    saveProjectAs,
    restoreProjectPackage,
  }), [openProjectPackage, restoreProjectPackage, saveProjectPackage, saveProjectAs])

  useEffect(() => {
    const handleSaveKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s") return
      event.preventDefault()
      if (document.querySelector('[aria-modal="true"]')) return
      if (event.shiftKey) saveProjectAs()
      else saveProjectPackage()
    }
    window.addEventListener("keydown", handleSaveKey)
    return () => window.removeEventListener("keydown", handleSaveKey)
  }, [saveProjectAs, saveProjectPackage])

  useEffect(() => restoreStartupProjectFromRuntime({
    desktopApi: window.rxncanvasDesktop,
    restoreProjectPackages: (payloads) => {
      restoreStartupProjectPackagesRef.current?.(payloads)
    },
    onSettled: () => setStartupRestorePending(false),
  }), [])

  useEffect(() => watchDesktopEngineStatus({
    desktopApi: window.rxncanvasDesktop,
    setEngineStatus,
  }), [engineStartupAttempt])

  const handleImportInputChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const transition = pendingImportProjectTransition(activeProjectId, pendingImportProjectIdRef.current)
    pendingImportProjectIdRef.current = transition.pendingImportProjectId
    if (event.currentTarget.files) void importFiles(event.currentTarget.files, transition.projectId)
    event.currentTarget.value = ""
  }, [activeProjectId, importFiles])

  const selectFile = useCallback((fileId: string, options: FileSelectionOptions = {}) => {
    const relatedNode = nodes.find((node) => node.sourceFileId === fileId)
    if (relatedNode && !options.additive && !options.range) {
      const selection = nodeSourceDetailsSelection({ nodes, files, nodeId: relatedNode.id })
      if (selection) {
        applyNodeSourceDetailsSelectionState(appStateSetters, selection)
        autoSourceTabRef.current = false
        setCanvasRightTab("source")
        return
      }
    }
    const transition = selectSourceFileTransition({
      files,
      currentSelectedFileIds: selectedFileIds,
      lastSelectedFileId,
      fileId,
      options,
    })
    applySourceFileSelectionState(appStateSetters, transition)
    autoSourceTabRef.current = true
    setCanvasRightTab("source")
  }, [appStateSetters, files, lastSelectedFileId, nodes, selectedFileIds])

  const deleteProjectFiles = useCallback((fileIds: string[]) => {
    const deletedFileIds = new Set(fileIds)
    if (deletedFileIds.size === 0) return

    const deletedNodeIds = new Set(nodes.filter((node) => node.sourceFileId && deletedFileIds.has(node.sourceFileId)).map((node) => node.id))
    if (deletedNodeIds.size > 0) {
      pushEditHistory()
      const remaining = deleteCanvasSelection({ nodes, edges, barriers }, { nodeIds: [...deletedNodeIds], edgeIds: [], barrierIds: [] })
      setNodes(remaining.nodes)
      setEdges(remaining.edges)
      setBarriers(remaining.barriers)
      setSelectedNodeIds((current) => current.filter((nodeId) => !deletedNodeIds.has(nodeId)))
      const remainingEdgeIds = new Set(remaining.edges.map((edge) => edge.id))
      setSelectedEdgeIds((current) => current.filter((edgeId) => remainingEdgeIds.has(edgeId)))
      setSelectedBarrierIds((current) => current.filter((barrierId) => {
        const barrier = barriers.find((item) => item.id === barrierId)
        return barrier ? !deletedNodeIds.has(barrier.sourceId) && !deletedNodeIds.has(barrier.targetId) : true
      }))
    }
    const nextFiles = files.filter((file) => !deletedFileIds.has(file.id))
    const fallbackFileId = nextFiles[0]?.id ?? null
    const nextSelectedFileIds = selectedFileIds.filter((fileId) => !deletedFileIds.has(fileId))
    setFiles(nextFiles)
    setSelectedFileIds(nextSelectedFileIds.length > 0 ? nextSelectedFileIds : fallbackFileId ? [fallbackFileId] : [])
    setSelectedFileId(selectedFileId && !deletedFileIds.has(selectedFileId) ? selectedFileId : fallbackFileId)
    setLastSelectedFileId(lastSelectedFileId && !deletedFileIds.has(lastSelectedFileId) ? lastSelectedFileId : fallbackFileId)
    setInspectorMode("inspector")
  }, [barriers, edges, files, lastSelectedFileId, nodes, pushEditHistory, selectedFileId, selectedFileIds])

  const selectNode = useCallback((nodeId: string, mode: GraphSelectionMode = "replace") => {
    if (keyboardEdgeSourceId && keyboardEdgeSourceId !== nodeId) {
      createConnectionEdgeAction({
        edges,
        nodes,
        sourceId: keyboardEdgeSourceId,
        targetId: nodeId,
        appStateSetters,
        pushEditHistory,
      })
      setKeyboardEdgeSourceId(null)
      return
    }
    const transition = canvasNodeSelectionTransition({
      nodeIds: selectedNodeIds,
      edgeIds: selectedEdgeIds,
      barrierIds: selectedBarrierIds,
    }, nodeId, mode, keyboardEdgeSourceId)
    applyCanvasSelectionTransitionState(appStateSetters, transition)
  }, [appStateSetters, edges, keyboardEdgeSourceId, nodes, pushEditHistory, selectedBarrierIds, selectedEdgeIds, selectedNodeIds])

  const selectEdge = useCallback((edgeId: string, mode: GraphSelectionMode = "replace") => {
    const transition = canvasEdgeSelectionTransition({
      nodeIds: selectedNodeIds,
      edgeIds: selectedEdgeIds,
      barrierIds: selectedBarrierIds,
    }, edgeId, mode)
    applyCanvasSelectionTransitionState(appStateSetters, transition)
  }, [appStateSetters, selectedBarrierIds, selectedEdgeIds, selectedNodeIds])

  const selectBarrier = useCallback((barrierId: string, mode: GraphSelectionMode = "replace") => {
    const transition = canvasBarrierSelectionTransition({
      nodeIds: selectedNodeIds,
      edgeIds: selectedEdgeIds,
      barrierIds: selectedBarrierIds,
    }, barrierId, mode)
    applyCanvasSelectionTransitionState(appStateSetters, transition)
  }, [appStateSetters, selectedBarrierIds, selectedEdgeIds, selectedNodeIds])

  const updateEdgeLabel = useCallback((edgeId: string, label: string) => {
    const normalizedLabel = label.trim() || "path"
    const edge = edges.find((item) => item.id === edgeId)
    if (!edge || edge.label === normalizedLabel) return
    pushEditHistory()
    setEdges(edges.map((item) => item.id === edgeId ? { ...item, label: normalizedLabel } : item))
  }, [edges, pushEditHistory])

  const updateBarrierLabel = useCallback((barrierId: string, label: string | null) => {
    const normalizedLabel = label?.trim() || undefined
    const barrier = barriers.find((item) => item.id === barrierId)
    if (!barrier || barrier.label === normalizedLabel) return
    pushEditHistory()
    setBarriers(barriers.map((item) => item.id === barrierId ? { ...item, label: normalizedLabel } : item))
  }, [barriers, pushEditHistory])

  const updateNodeCoefficient = useCallback((nodeId: string, coefficient: number) => {
    updateNodeCoefficientAction({ nodes, nodeId, coefficient, appStateSetters, pushEditHistory })
  }, [appStateSetters, nodes, pushEditHistory])

  const renameNode = useCallback((nodeId: string, label: string) => {
    const nextLabel = label.trim()
    if (!nextLabel) return
    const node = nodes.find((item) => item.id === nodeId)
    if (!node || node.label === nextLabel) return
    pushEditHistory()
    setNodes((current) => current.map((item) => item.id === nodeId ? { ...item, label: nextLabel } : item))
  }, [nodes, pushEditHistory])

  const updateNodeManualStructure = useCallback((nodeId: string, structure: ManualStructurePayload | null) => {
    updateNodeManualStructureAction({ nodes, nodeId, structure, appStateSetters, pushEditHistory })
  }, [appStateSetters, nodes, pushEditHistory])

  const saveNodeManualStructure = useCallback((nodeId: string, structure: ManualStructurePayload) => {
    updateNodeManualStructure(nodeId, structure)
  }, [updateNodeManualStructure])

  const resetNodeManualStructure = useCallback((nodeId: string) => {
    updateNodeManualStructure(nodeId, null)
  }, [updateNodeManualStructure])

  const openExportPanel = useCallback(() => {
    if (activeProject && !window.rxncanvasDesktop) setInspectorMode("export")
  }, [activeProject])

  const exportReportFormat = useCallback(async (format: ReportExportFormat) => {
    if (!activeProject || exportBusy) return
    setInspectorMode("inspector")
    const exportSources = await loadSourceDetails(activeProjectId, files.filter(file => nodes.some(node => node.sourceFileId === file.id)), ["atoms", "modes", "displacements"])
    const sourceById = new Map(exportSources.map(file => [file.id, file]))
    const completed = await exportSelectedReportFormats({
      exportOptions: {
        ...defaultReportExportOptions,
        formats: [format],
        basename: activeCanvasLabel,
        title: activeCanvasLabel,
      },
      projectLabel: activeProject.label,
      abbreviateGroups: desktopPreferences.abbreviateGroups,
      nodes,
      edges,
      files: files.map(file => sourceById.get(file.id) ?? file),
      rows: energyRows,
      desktopApi: window.rxncanvasDesktop,
      setExportBusy,
      setExportStatus,
    })
    if (!completed && !window.rxncanvasDesktop) setInspectorMode("export")
  }, [activeCanvasLabel, activeProject, desktopPreferences.abbreviateGroups, edges, energyRows, exportBusy, files, nodes])

  useEffect(() => window.rxncanvasDesktop?.onMenuExport?.(exportReportFormat), [exportReportFormat])

  const openSourceFileInSystemApp = useCallback(async (fileId: string) => {
    const file = files.find((item) => item.id === fileId)
    if (!file) return
    try {
      const result = await window.rxncanvasDesktop?.openSourceFile?.({
        projectId: activeProjectId,
        sourceId: file.id,
        checksum: file.checksum,
        storedPath: file.storedPath,
        sourcePath: file.sourcePath,
        name: file.name,
        sourceKind: file.parse?.sourceKind ?? file.kind,
        parserId: file.parse?.parserId,
      })
      if (!result || result.ok || result.canceled) return
      throw new Error(result.error || "Could not open the raw source file.")
    } catch (error) {
      setProjectValidation({
        valid: false,
        summary: {},
        issues: [{
          severity: "error",
          code: "source_open_failed",
          message: `${file.name}: ${error instanceof Error ? error.message : "Could not open the raw source file."}`,
        }],
      })
    }
  }, [activeProjectId, files])


  const hydrateSourceParseForStructure = useCallback(async (file: SourceFile): Promise<SourceParseResult | null> => {
    const [loaded] = await loadSourceDetails(activeProjectId, [file], ["atoms", "modes", "displacements"])
    return loaded?.parse ?? null
  }, [activeProjectId])

  const setRelativeEnergyZeroFromNode = useCallback((nodeId: string) => {
    const transition = relativeEnergyZeroSelectionTransition(energySettings, nodeId)
    setEnergySettings(transition.energySettings)
    applyCanvasSelection(transition.selection)
    setKeyboardEdgeSourceId(transition.keyboardEdgeSourceId)
    setInspectorMode(transition.inspectorMode)
  }, [applyCanvasSelection, energySettings])

  const setEnergySource = useCallback((energySource: EnergyDisplayOptions["energySource"]) => {
    setEnergySettings(current => current.energySource === energySource ? current : { ...current, energySource })
  }, [])

  const setAppearancePreference = useCallback((appearance: AppearancePreference) => {
    setDesktopPreferences((current) => normalizeDesktopPreferences({ ...current, appearance }))
    void window.rxncanvasDesktop?.setPreferences?.({ appearance })
  }, [])

  const chooseSourceOpener = useCallback((profile: SourceOpenerProfile) => {
    void window.rxncanvasDesktop?.chooseExternalApp?.({ profile }).then((result) => {
      if (result?.preferences) setDesktopPreferences(normalizeDesktopPreferences(result.preferences))
    })
  }, [])

  useEffect(() => {
    if (!settingsOpen) return
    let disposed = false
    void window.rxncanvasDesktop?.getSourceOpenerApps?.().then((apps) => {
      if (!disposed) setSourceOpenerApps(apps)
    }).catch(() => {
      if (!disposed) setSourceOpenerApps({})
    })
    return () => { disposed = true }
  }, [settingsOpen, desktopPreferences.sourceOpeners])

  const clearCanvasSelection = useCallback(() => {
    clearCanvasSelectionAction(appStateSetters)
  }, [appStateSetters])

  const nudgeSelectedNodes = useCallback((delta: Point) => {
    nudgeSelectedNodesAction({ nodes, selectedNodeIds, delta, appStateSetters, pushEditHistory })
  }, [appStateSetters, nodes, pushEditHistory, selectedNodeIds])

  const deleteSelection = useCallback((selectionOverride?: CanvasSelectionIds) => {
    const selection = selectionOverride ?? {
      nodeIds: selectedNodeIds,
      edgeIds: selectedEdgeIds,
      barrierIds: selectedBarrierIds,
    }
    deleteCanvasSelectionAction({
      nodes,
      edges,
      barriers,
      selection,
      appStateSetters,
      pushEditHistory,
    })
  }, [appStateSetters, barriers, edges, nodes, pushEditHistory, selectedBarrierIds, selectedEdgeIds, selectedNodeIds])

  const selectAllCanvasItems = useCallback(() => {
    applyCanvasSelectionState(appStateSetters, selectAllCanvasGraphItems({ nodes, edges, barriers }))
    appStateSetters.setInspectorMode("inspector")
  }, [appStateSetters, barriers, edges, nodes])

  const copyCanvasSelection = useCallback(() => {
    const payload = copyCanvasSelectionPayload({ nodes, edges, barriers }, {
      nodeIds: selectedNodeIds,
      edgeIds: selectedEdgeIds,
      barrierIds: selectedBarrierIds,
    })
    if (!payload) return
    canvasClipboardRef.current = payload
    canvasClipboardPasteIndexRef.current = 0
  }, [barriers, edges, nodes, selectedBarrierIds, selectedEdgeIds, selectedNodeIds])

  const pasteCanvasClipboard = useCallback(() => {
    const pasteIndex = canvasClipboardPasteIndexRef.current + 1
    const result = pasteCanvasClipboardPayload(
      { nodes, edges, barriers },
      canvasClipboardRef.current,
      { pasteIndex, reservedIds: projectGraphIds },
    )
    if (!result) {
      void pasteImagesFromSystemClipboard()
      return
    }
    pushEditHistory()
    setNodes(result.collections.nodes)
    setEdges(result.collections.edges)
    setBarriers(result.collections.barriers)
    applyCanvasSelectionState(appStateSetters, result.selection)
    appStateSetters.setInspectorMode("inspector")
    canvasClipboardPasteIndexRef.current = pasteIndex
  }, [appStateSetters, barriers, edges, nodes, pasteImagesFromSystemClipboard, projectGraphIds, pushEditHistory])

  const cutCanvasSelection = useCallback(() => {
    const selection = {
      nodeIds: selectedNodeIds,
      edgeIds: selectedEdgeIds,
      barrierIds: selectedBarrierIds,
    }
    const payload = copyCanvasSelectionPayload({ nodes, edges, barriers }, selection)
    if (!payload) return
    canvasClipboardRef.current = payload
    canvasClipboardPasteIndexRef.current = 0
    deleteSelection(selection)
  }, [barriers, deleteSelection, edges, nodes, selectedBarrierIds, selectedEdgeIds, selectedNodeIds])

  const contextMenuNodeId = canvasContextMenu?.target.kind === "node" ? canvasContextMenu.target.nodeId : null
  const contextMenuNode = contextMenuNodeId ? nodeMap.get(contextMenuNodeId) ?? null : null
  const contextMenuEdgeId = canvasContextMenu?.target.kind === "edge" ? canvasContextMenu.target.edgeId : null
  const contextMenuAnnotationId = canvasContextMenu?.target.kind === "annotation" ? canvasContextMenu.target.annotationId : null
  const beginMoveAnnotation = useCallback(() => {
    pushEditHistory()
  }, [pushEditHistory])
  const moveAnnotation = useCallback((annotationId: string, position: Point) => {
    setAnnotations((current) => current.map((annotation) => (
      annotation.id === annotationId ? { ...annotation, position } : annotation
    )))
  }, [])
  const deleteContextMenuSelection = useCallback(() => {
    if (!canvasContextMenu) return
    if (canvasContextMenu.target.kind === "annotation") {
      pushEditHistory()
      deleteAnnotation(canvasContextMenu.target.annotationId)
      setCanvasContextMenu(null)
      return
    }
    deleteSelection(canvasContextMenu.target.selection)
    setCanvasContextMenu(null)
  }, [canvasContextMenu, deleteAnnotation, deleteSelection, pushEditHistory])

  const renameContextMenuNode = useCallback(() => {
    if (!contextMenuNodeId) return
    setRenameEditingNodeId(contextMenuNodeId)
    setCanvasContextMenu(null)
  }, [contextMenuNodeId])

  const setZeroFromContextMenuNode = useCallback(() => {
    if (!contextMenuNodeId) return
    setRelativeEnergyZeroFromNode(contextMenuNodeId)
    setCanvasContextMenu(null)
  }, [contextMenuNodeId, setRelativeEnergyZeroFromNode])

  const handleCanvasKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    handleCanvasKeyboardEvent(event, hasCanvasSelection, {
      undoEdit,
      redoEdit,
      selectAllCanvasItems,
      copyCanvasSelection,
      pasteCanvasClipboard,
      cutCanvasSelection,
      deleteSelection,
      clearCanvasSelection,
      nudgeSelectedNodes,
    })
  }, [
    clearCanvasSelection,
    copyCanvasSelection,
    cutCanvasSelection,
    deleteSelection,
    hasCanvasSelection,
    nudgeSelectedNodes,
    pasteCanvasClipboard,
    redoEdit,
    selectAllCanvasItems,
    undoEdit,
  ])

  const setClampedProjectRailWidth = useCallback((nextWidth: number) => {
    setProjectRailWidth(clamp(nextWidth, projectRailMinWidth, projectRailMaxWidth))
  }, [])

  const setClampedRightSidebarWidth = useCallback((nextWidth: number) => {
    const maxViewportWidth = typeof window !== "undefined" ? Math.max(rightSidebarMinWidth, window.innerWidth - 420) : rightSidebarMaxWidth
    setRightSidebarWidth(clamp(nextWidth, rightSidebarMinWidth, Math.min(rightSidebarMaxWidth, maxViewportWidth)))
  }, [])

  const startProjectRailResize = useCallback((event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = projectRailWidth
    document.body.classList.add("is-resizing-sidebar", "is-resizing-left-sidebar")
    const moveProjectRail = (moveEvent: globalThis.PointerEvent) => {
      setClampedProjectRailWidth(startWidth + moveEvent.clientX - startX)
    }
    const stopProjectRailResize = () => {
      document.body.classList.remove("is-resizing-sidebar", "is-resizing-left-sidebar")
      window.removeEventListener("pointermove", moveProjectRail)
      window.removeEventListener("pointerup", stopProjectRailResize)
      window.removeEventListener("pointercancel", stopProjectRailResize)
    }
    window.addEventListener("pointermove", moveProjectRail)
    window.addEventListener("pointerup", stopProjectRailResize)
    window.addEventListener("pointercancel", stopProjectRailResize)
  }, [projectRailWidth, setClampedProjectRailWidth])

  const startRightSidebarResize = useCallback((event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = rightSidebarWidth
    document.body.classList.add("is-resizing-sidebar", "is-resizing-right-sidebar")
    const moveRightSidebar = (moveEvent: globalThis.PointerEvent) => {
      setClampedRightSidebarWidth(startWidth - (moveEvent.clientX - startX))
    }
    const stopRightSidebarResize = () => {
      document.body.classList.remove("is-resizing-sidebar", "is-resizing-right-sidebar")
      window.removeEventListener("pointermove", moveRightSidebar)
      window.removeEventListener("pointerup", stopRightSidebarResize)
      window.removeEventListener("pointercancel", stopRightSidebarResize)
    }
    window.addEventListener("pointermove", moveRightSidebar)
    window.addEventListener("pointerup", stopRightSidebarResize)
    window.addEventListener("pointercancel", stopRightSidebarResize)
  }, [rightSidebarWidth, setClampedRightSidebarWidth])

  const toggleLeftSidebar = useCallback(() => {
    if (isCompactLayout) {
      setCompactLeftRailOpen((current) => !current)
    } else {
      setLeftSidebarOpen((current) => !current)
    }
  }, [isCompactLayout])

  const toggleRightPanel = useCallback(() => {
    if (comparing) setStructuresOpen(!structuresOpen)
    else setRightSidebarOpen((current) => !current)
  }, [comparing, setStructuresOpen, structuresOpen])

  const openSettings = useCallback((returnFocusTo?: HTMLElement | null) => {
    const activeElement = document.activeElement
    settingsReturnFocusRef.current = returnFocusTo
      ?? (activeElement instanceof HTMLElement ? activeElement : null)
    setSettingsOpen(true)
  }, [])

  const renderProjectRail = () => (
    <ProjectRail
      collapsed={!leftSidebarVisible}
      isMacDesktop={isMacDesktop}
      onCollapse={toggleLeftSidebar}
      projects={projects}
      activeProjectId={activeProjectId}
      files={files}
      selectedFileIds={selectedFileIds}
      onCreateProject={createProject}
      onOpenProject={openProject}
      onDeleteProject={deleteProject}
      onOpenProjectPackage={openProjectPackage}
      onImportFiles={openImportPicker}
      onDropProjectFiles={(projectId, droppedFiles) => void importFiles(droppedFiles, projectId)}
      onSelectFile={selectFile}
      onDeleteFiles={deleteProjectFiles}
      canvases={canvasTabs}
      activeCanvasId={activeCanvasTabId}
      onSelectCanvas={switchCanvasTab}
      onCreateCanvas={createCanvasTab}
      onDeleteCanvas={deleteCanvasTab}
      onOpenSettings={openSettings}
      width={projectRailWidth}
      minWidth={projectRailMinWidth}
      maxWidth={projectRailMaxWidth}
      onResizePointerDown={startProjectRailResize}
      onResizeStep={setClampedProjectRailWidth}
    />
  )

  const workbenchCommands = useMemo<WorkbenchCommand[]>(() => ([
    { id: "comparison", label: comparing ? "Return to Canvas" : "Path Comparison", group: "View", run: () => setViewMode(comparing ? "canvas" : "comparison") },
    { id: "tool-select", label: "Select Tool", group: "Tools", shortcut: "V", run: () => setTool("select") },
    { id: "tool-pan", label: "Pan Tool", group: "Tools", shortcut: "H", run: () => setTool("pan") },
    { id: "tool-text", label: "Text Tool", group: "Tools", shortcut: "X", run: () => setTool("text"), enabled: !comparing || comparisonToolbarState.editable },
    { id: "insert-image", label: "Insert Image", group: "Tools", shortcut: "I", run: openImagePicker, enabled: !comparing || comparisonToolbarState.editable },
    { id: "table", label: tableDrawerOpen ? "Close Table" : "Open Table", group: "View", shortcut: "T", run: () => setViewMode(tableDrawerOpen ? "canvas" : "table") },
    { id: "maximize-workspace", label: workspaceMaximized ? "Restore Workspace Layout" : "Maximize Workspace", group: "View", shortcut: "M", run: toggleWorkspaceMaximize, enabled: canToggleWorkspaceMaximize },
    { id: "fit-view", label: "Reset Canvas View", group: "View", shortcut: "F", run: fitCanvasViewport },
    { id: "auto-layout", label: "Auto Layout", group: "View", shortcut: "A", run: applyAutoLayout, enabled: nodes.length > 0 },
    { id: "toggle-projects", label: leftSidebarVisible ? "Hide Project Sidebar" : "Show Project Sidebar", group: "View", run: () => {
      if (isCompactLayout) setCompactLeftRailOpen((current) => !current)
      else setLeftSidebarOpen((current) => !current)
    } },
    { id: "toggle-inspector", label: comparing ? (structuresOpen ? "Hide Structures" : "Show Structures") : (rightSidebarOpen ? "Hide Inspector" : "Show Inspector"), group: "View", run: () => {
      if (comparing) setStructuresOpen(!structuresOpen)
      else setRightSidebarOpen((current) => !current)
    } },
    { id: "save", label: "Save Project", group: "Project", shortcut: "⌘S", run: saveProjectPackage },
    { id: "save-as", label: "Save Project As…", group: "Project", shortcut: "⇧⌘S", run: saveProjectAs },
    ...(window.rxncanvasDesktop
      ? (["png", "xlsx", "cdxml"] as const).map((format) => ({
        id: `export-${format}`, label: `Export ${format.toUpperCase()}`, group: "Project" as const,
        run: () => void exportReportFormat(format), enabled: !exportBusy,
      }))
      : [{ id: "export", label: "Export…", group: "Project" as const, run: openExportPanel }]),
    { id: "open-project", label: "Open Project…", group: "Project", shortcut: "⌘O", run: () => void openProjectPackage() },
    { id: "import", label: "Import Calculation Files", group: "Project", shortcut: "⇧⌘I", run: () => openImportPicker() },
    { id: "settings", label: "Open Settings", group: "Project", run: () => openSettings() },
    { id: "undo", label: comparing ? "Undo Comparison Edit" : "Undo Canvas Edit", group: "Edit", shortcut: "⌘Z", run: comparing ? handleComparisonUndo : undoEdit, enabled: comparing ? comparisonToolbarState.canUndo : historyPast.length > 0 },
    { id: "redo", label: comparing ? "Redo Comparison Edit" : "Redo Canvas Edit", group: "Edit", shortcut: "⇧⌘Z", run: comparing ? handleComparisonRedo : redoEdit, enabled: comparing ? comparisonToolbarState.canRedo : historyFuture.length > 0 },
  ] satisfies WorkbenchCommand[]).filter(command => (activeProject || command.id === "settings") && (!comparing || !["auto-layout", "fit-view"].includes(command.id))), [activeProject, comparing, comparisonToolbarState.canRedo, comparisonToolbarState.canUndo, comparisonToolbarState.editable, canToggleWorkspaceMaximize, setViewMode, applyAutoLayout, exportBusy, exportReportFormat, fitCanvasViewport, handleComparisonRedo, handleComparisonUndo, historyFuture.length, historyPast.length, isCompactLayout, leftSidebarVisible, nodes.length, openExportPanel, openImagePicker, openSettings, redoEdit, rightSidebarOpen, setStructuresOpen, structuresOpen, tableDrawerOpen, toggleWorkspaceMaximize, undoEdit, workspaceMaximized, saveProjectPackage, saveProjectAs, openProjectPackage, openImportPicker])

  useEffect(() => {
    if (appModalOpen) setCommandPaletteOpen(false)
  }, [appModalOpen])

  useEffect(() => {
    const handleCommandKey = (event: globalThis.KeyboardEvent) => {
      const paletteShortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k"
      if (paletteShortcut) {
        event.preventDefault()
        if (!commandPaletteOpen && (appModalOpen || document.querySelector('[aria-modal="true"]'))) return
        setCommandPaletteOpen((current) => !current)
        return
      }
      if (commandPaletteOpen || isEditablePasteTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) return
      const commandByKey: Record<string, string> = { v: "tool-select", h: "tool-pan", x: "tool-text", i: "insert-image", t: "table", m: "maximize-workspace", f: "fit-view", a: "auto-layout" }
      const commandId = commandByKey[event.key.toLowerCase()]
      if (!commandId || document.querySelector('[aria-modal="true"]')) return
      const command = workbenchCommands.find((candidate) => candidate.id === commandId)
      if (!command || command.enabled === false) return
      event.preventDefault()
      command.run()
    }
    window.addEventListener("keydown", handleCommandKey)
    return () => window.removeEventListener("keydown", handleCommandKey)
  }, [appModalOpen, commandPaletteOpen, workbenchCommands])

  const appShellClassName = `app-shell theme-${theme}${isMacDesktop ? " is-macos-desktop" : ""}${isCompactLayout ? " is-compact-layout" : ""}${isCompactLayout && compactLeftRailOpen ? " is-compact-left-open" : ""}${leftSidebarVisible ? "" : " is-left-collapsed"}${rightPanelOpen ? "" : " is-right-collapsed"}${comparing ? " is-comparison-view" : ""}${desktopWindowState.isFullScreen ? " is-window-fullscreen" : ""}${desktopWindowState.isMaximized ? " is-window-maximized" : ""}${desktopWindowState.isFullScreen || desktopWindowState.isMaximized ? " is-window-edge-to-edge" : ""}${tableDrawerOpen || structurePreviewNode || structureEditorNode ? " has-overlay-view" : ""}`

  const desktopEnginePending = Boolean(window.rxncanvasDesktop?.getEngineStatus) && engineStatus === null
  const desktopEngineError = window.rxncanvasDesktop?.getEngineStatus && engineStatus?.ok === false
    ? engineStatus.error
    : null
  if (startupRestorePending || desktopEnginePending || desktopEngineError) {
    return (
      <div className={`${appShellClassName} is-startup-restoring`} style={appShellStyle}>
        <div className="startup-restore-view" role={desktopEngineError ? "alert" : "status"} aria-live="polite">
          {desktopEngineError ? <>
            <strong>Couldn't open RxnCanvas</strong>
            <span title={desktopEngineError.message}>The local calculation tools could not start. Retrying automatically…</span>
            <Button variant="default" size="sm" onClick={() => setEngineStartupAttempt((attempt) => attempt + 1)}>Try again</Button>
          </> : <>
            <span className="startup-restore-spinner" aria-hidden="true" />
            <strong>Opening RxnCanvas</strong>
            <span>Preparing your workspace…</span>
          </>}
        </div>
      </div>
    )
  }

  return (
    <div
      className={appShellClassName}
      style={appShellStyle}
    >
      <input
        ref={importInputRef}
        className="visually-hidden"
        type="file"
        multiple
        onChange={handleImportInputChange}
        aria-label="Import calculation files"
      />
      <input
        ref={imageInputRef}
        className="visually-hidden"
        type="file"
        accept="image/*"
        multiple
        onChange={handleImageInputChange}
        aria-label="Insert image file"
      />
      <input
        ref={projectInputRef}
        className="visually-hidden"
        type="file"
        accept=".rxncanvas,application/vnd.sqlite3"
        onChange={handleProjectInputChange}
        aria-label="Open project package"
      />

      {saving.confirmation ? <UnsavedChangesDialog label={saving.confirmation.label} onChoose={saving.choose} /> : null}
      {settingsOpen ? (
        <SettingsPanel
          preferences={desktopPreferences}
          sourceOpenerApps={sourceOpenerApps}
          desktopAvailable={Boolean(window.rxncanvasDesktop?.getPreferences)}
          onAutosaveChange={(enabled) => {
            setDesktopPreferences((current) => ({ ...current, autosaveEnabled: enabled }))
            void window.rxncanvasDesktop?.setPreferences?.({ autosaveEnabled: enabled }).catch((error: unknown) => {
              setDesktopPreferences((current) => ({ ...current, autosaveEnabled: !enabled }))
              setProjectValidation({ valid: false, summary: {}, issues: [{
                severity: "error", code: "preference_save_failed",
                message: `Could not update autosave: ${error instanceof Error ? error.message : String(error)}`,
              }] })
            })
          }}
          onAppearanceChange={setAppearancePreference}
          onEnergyUnitChange={energyOutputUnit => {
            setDesktopPreferences(current => ({ ...current, energyOutputUnit }))
            void window.rxncanvasDesktop?.setPreferences?.({ energyOutputUnit })
          }}
          onEnergyDecimalPlacesChange={energyDecimalPlaces => {
            setDesktopPreferences(current => ({ ...current, energyDecimalPlaces }))
            void window.rxncanvasDesktop?.setPreferences?.({ energyDecimalPlaces })
          }}
          onAbbreviateGroupsChange={(enabled) => {
            setDesktopPreferences((current) => ({ ...current, abbreviateGroups: enabled }))
            void window.rxncanvasDesktop?.setPreferences?.({ abbreviateGroups: enabled })
          }}
          onChooseOpener={chooseSourceOpener}
          onClose={() => setSettingsOpen(false)}
          returnFocusTo={settingsReturnFocusRef.current}
        />
      ) : null}

      {commandPaletteOpen && !appModalOpen ? <CommandPalette commands={workbenchCommands} onClose={() => setCommandPaletteOpen(false)} /> : null}

      {canvasContextMenu ? (
        <PositionedMenu x={canvasContextMenu.x} y={canvasContextMenu.y} onClose={() => setCanvasContextMenu(null)}
          label={contextMenuNodeId ? "Node context menu" : contextMenuEdgeId ? "Edge context menu" : contextMenuAnnotationId ? "Canvas annotation context menu" : "Canvas context menu"}
        >
          {contextMenuNodeId ? (
            <>
              <PositionedMenuItem onSelect={renameContextMenuNode}>Rename</PositionedMenuItem>
              <label className="flex items-center gap-2 px-2 py-1">
                <span>Coefficient</span>
                <Input compact
                  type="number"
                  inputMode="decimal"
                  name="node-coefficient"
                  autoComplete="off"
                  defaultValue={contextMenuNode ? nodeCoefficient(contextMenuNode) : 1}
                  aria-label="Node coefficient"
                  onPointerDown={(event) => event.stopPropagation()}
                  onKeyDown={(event) => {
                    event.stopPropagation()
                    if (event.key === "Enter") event.currentTarget.blur()
                    if (event.key === "Escape") setCanvasContextMenu(null)
                  }}
                  onBlur={(event) => {
                    if (!contextMenuNodeId) return
                    const value = Number(event.currentTarget.value)
                    if (Number.isFinite(value) && value !== 0) updateNodeCoefficient(contextMenuNodeId, Number(value.toFixed(6)))
                    setCanvasContextMenu(null)
                  }}
                />
              </label>
              <PositionedMenuItem onSelect={setZeroFromContextMenuNode}>Set zero</PositionedMenuItem>
            </>
          ) : null}
          <PositionedMenuItem destructive onSelect={deleteContextMenuSelection}>
            Delete
          </PositionedMenuItem>
        </PositionedMenu>
      ) : null}

      <main className={`workspace${leftSidebarVisible ? "" : " is-left-collapsed"}${rightPanelOpen ? "" : " is-right-collapsed"}`}>
        {isCompactLayout && compactLeftRailOpen ? (
          <div
            className="sidebar-backdrop sidebar-backdrop-left"
            aria-hidden="true"
            onClick={() => setCompactLeftRailOpen(false)}
          />
        ) : null}
        <div className="sidebar-slot sidebar-slot-left" data-open={leftSidebarVisible || undefined}>
          {renderProjectRail()}
        </div>

        <section className={`workbench-shell view-canvas${tableDrawerOpen ? " has-table-drawer" : ""}`} aria-label="Reaction flow workspace">
          <header className={`window-toolbar${!activeProject ? " is-welcome" : ""}`} aria-label="Window toolbar">
            {!leftSidebarVisible ? (
              <div className="window-toolbar-leading">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Expand project sidebar"
                  title="Expand project sidebar"
                  aria-pressed={false}
                  onClick={toggleLeftSidebar}
                >
                  <PanelLeft size={16} />
                </Button>
              </div>
            ) : null}
            {activeProject ? <CanvasTabBar
              tabs={openCanvasTabs}
              activeTabId={activeCanvasTabId}
              dirtyTabIds={saving.dirtyCanvasIds.get(activeProject.id) ?? []}
              onSelectTab={switchCanvasTab}
              onCreateTab={createCanvasTab}
              onRenameTab={renameCanvasTab}
              onCloseTab={closeCanvasTab}
            /> : <span className="window-toolbar-spacer" aria-hidden="true" />}
            {activeProject && !rightPanelOpen ? (
              <div className="window-toolbar-actions" aria-label="Window actions">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={rightPanelAction}
                  title={rightPanelAction}
                  aria-pressed={false}
                  disabled={comparing && !comparisonHasRoute}
                  onClick={toggleRightPanel}
                >
                  <PanelRight size={16} />
                </Button>
              </div>
            ) : null}
          </header>
          <ProjectValidationNotice key={activeProjectId} validation={projectValidation} onDismiss={dismissed => setProjectValidation(current => current === dismissed ? null : current)} />
          {window.rxncanvasDesktop ? <ProjectValidationNotice validation={exportFailure} onDismiss={dismissed => setExportStatus(current => current === dismissed.issues[0].message ? "" : current)} /> : null}

          {!activeProject ? <ProjectWelcome onCreate={createProject} onOpen={openProjectPackage} /> : <div id="current-canvas-panel" role="tabpanel" aria-labelledby={`canvas-tab-${activeCanvasTabId}`} ref={canvasStageRef} className={comparing ? "comparison-stage" : `canvas-stage view-canvas${tableDrawerOpen ? " has-table-drawer" : ""}`}>
            <WorkbenchToolbar
              tool={tool}
              viewMode={viewMode}
              inert={tableDrawerOpen}
              onSetTool={setTool}
              onSetViewMode={setViewMode}
              energySource={energySettings.energySource}
              onEnergySourceChange={setEnergySource}
              canUndo={comparing ? comparisonToolbarState.canUndo : historyPast.length > 0}
              canRedo={comparing ? comparisonToolbarState.canRedo : historyFuture.length > 0}
              onUndo={comparing ? handleComparisonUndo : undoEdit}
              onRedo={comparing ? handleComparisonRedo : redoEdit}
              undoLabel={comparing ? "Undo comparison edit" : "Undo canvas edit"}
              redoLabel={comparing ? "Redo comparison edit" : "Redo canvas edit"}
              showAutoLayout={!comparing}
              onAutoLayout={applyAutoLayout}
              maximized={workspaceMaximized}
              canToggleMaximize={canToggleWorkspaceMaximize}
              onToggleMaximize={toggleWorkspaceMaximize}
              canUseTextTool={!comparing || comparisonToolbarState.editable}
              canInsertImage={!comparing || comparisonToolbarState.editable}
              onInsertImage={openImagePicker}
              onExtraHostChange={setToolbarExtraHost}
              placement={toolbarPlacement}
              onDragStart={handleToolbarDragStart}
              toolbarRef={toolbarRef}
              style={toolbarStyle}
            />
            {comparing && comparison ? <Suspense fallback={<div role="status">Opening comparison…</div>}>
              <PathComparison key={canvasViewKey} nodes={nodes} edges={edges} files={files} rows={energyRows} energy={energyDisplayOptions}
                abbreviateGroups={desktopPreferences.abbreviateGroups} showStructures={structuresOpen} rightTab={comparisonRightTab} presentation={comparison}
                hydrate={hydrateSourceParseForStructure}
                tool={tool}
                annotations={comparisonAnnotations}
                onAnnotationsChange={setComparisonAnnotations}
                toolbarExtraHost={toolbarExtraHost}
                controlsHost={comparisonControlsHost}
                sidebarHost={comparisonSidebarHost}
                actionsRef={comparisonActionsRef}
                onToolbarStateChange={setComparisonToolbarState}
                onHasRouteChange={setComparisonHasRoute}
                onReviewCandidates={reviewCandidatesForFile}
                onOpenSourceFile={openSourceFileInSystemApp}
                onEdit={(id, from) => { structureEditorReturnFocusRef.current = from; setStructureEditorNodeId(id) }} onReset={resetNodeManualStructure} />
            </Suspense> : <>
            {!window.rxncanvasDesktop && inspectorMode === "export" ? (
                <ExportDock
                  busy={exportBusy}
                  status={exportStatus}
                  onExportFormat={exportReportFormat}
                  onClose={() => setInspectorMode("inspector")}
                />
            ) : null}
            {window.rxncanvasDesktop && exportBusy ? (
              <div className="export-result-notice" role="status">
                <span>{exportStatus}</span>
              </div>
            ) : null}

            <div className="workbench-view-track" data-view-mode="canvas">
              <div className="workbench-view-pane canvas-view-pane">
                <CanvasSurface
                  canvasRef={canvasRef}
                  canvasWorldRef={canvasWorldRef}
                  abbreviateGroups={desktopPreferences.abbreviateGroups}
                  nodes={nodes}
                  files={files}
                  edges={edges}
                  barriers={barriers}
                  annotations={annotations}
                  nodeMap={nodeMap}
                  selectedNodeIds={selectedNodeIds}
                  selectedEdgeIds={selectedEdgeIds}
                  selectedBarrierIds={selectedBarrierIds}
                  keyboardEdgeSourceId={keyboardEdgeSourceId}
                  tool={tool}
	                  viewport={viewport}
	                  rubberBandDraft={dragState?.kind === "rubber" ? dragState : null}
	                  connectionDraft={connectionDraft}
                  barrierDraft={barrierDraft}
                  energyDisplayOptions={energyDisplayOptions}
                  energyRows={energyRows}
                  relativeZeroNodeId={relativeZeroNodeId}
                  onCanvasPointerDown={handleCanvasPointerDown}
                  onCanvasKeyDown={handleCanvasKeyDown}
                  onPointerMove={handlePointerMove}
                  onPointerEnd={endDrag}
                  onNodePointerDown={handleNodePointerDown}
                  onNodeResizePointerDown={handleNodeResizePointerDown}
                  onNodePointerUp={completeConnectionToNode}
                  onStartConnection={startConnection}
                  onStartBarrierAnnotation={startBarrierAnnotation}
                  onStartKeyboardConnection={startKeyboardConnection}
                  onSelectNode={selectNode}
                  onSelectEdge={selectEdge}
                  onSelectBarrier={selectBarrier}
                  onSetNodeCoefficient={updateNodeCoefficient}
                  onUpdateEdgeLabel={updateEdgeLabel}
                  onUpdateBarrierLabel={updateBarrierLabel}
                  onSetRelativeEnergyZero={setRelativeEnergyZeroFromNode}
                  onOpenStructure={openStructurePreview}
                  onShowNodeSource={showNodeSourceDetails}
                  onRenameNode={renameNode}
                  renameEditingNodeId={renameEditingNodeId}
                  onRenameRequestHandled={handleRenameRequestHandled}
                  onOpenContextMenu={setCanvasContextMenu}
                  onRawFileDrop={handleCanvasRawFileDrop}
                  editingAnnotationId={editingAnnotationId}
                  onBeginEditAnnotation={setEditingAnnotationId}
                  onBeginMoveAnnotation={beginMoveAnnotation}
                  onMoveAnnotation={moveAnnotation}
                  onUpdateTextAnnotation={updateTextAnnotation}
                  onDeleteAnnotation={deleteAnnotation}
                />
                <MiniMap
                  nodes={nodes}
                  selectedNodeIds={selectedNodeIds}
                  viewport={viewport}
                  canvasRef={canvasRef}
                  onViewportPreview={previewCanvasViewport}
                  onViewportPreviewEnd={finishCanvasViewportPreview}
                  onViewportChange={commitMinimapViewport}
                  onZoomIn={zoomCanvasIn}
                  onZoomOut={zoomCanvasOut}
                  onReset={fitCanvasViewport}
                />
              </div>
            </div>
            {tableDrawerOpen ? (
              <div
                className="table-drawer-shell is-open"
                aria-hidden={false}
                onPointerDown={(event) => {
                  if (event.target === event.currentTarget) setViewMode("canvas")
                }}
              >
                <EnergyTableView
                  rows={energyRows}
                  selectedNodeId={selectedNodeId}
                  nodes={nodes}
                  edges={edges}
                  outputUnit={energyDisplayOptions.outputUnit}
                  onSetViewMode={setViewMode}
                  onClose={() => setViewMode("canvas")}
                  onSelectNode={(nodeId) => {
                    const transition = energyTableNodeSelectionTransition(nodeId)
                    applyCanvasSelection(transition.selection)
                    setInspectorMode(transition.inspectorMode)
                    setViewMode(transition.viewMode)
                  }}
                />
              </div>
            ) : null}
            </>}
          </div>}
        </section>

        {rightPanelOpen ? (
          <div
            className="sidebar-backdrop sidebar-backdrop-right"
            aria-hidden="true"
            onClick={toggleRightPanel}
          />
        ) : null}
        <div className="sidebar-slot sidebar-slot-right" data-open={rightPanelOpen || undefined}>
          {activeProject ? <InspectorPanel
            collapsed={!rightPanelOpen}
            mode={comparing ? "comparison" : "canvas"}
            canvasTab={canvasRightTab}
            onCanvasTabChange={handleCanvasRightTabChange}
            comparisonTab={comparisonRightTab}
            onComparisonTabChange={setComparisonRightTab}
            onCollapse={toggleRightPanel}
            node={selectedNode}
            file={selectedFile}
            rows={energyRows}
            files={files}
            abbreviateGroups={desktopPreferences.abbreviateGroups}
            energyDisplayOptions={energyDisplayOptions}
            onReviewCandidates={reviewCandidatesForFile}
            onOpenStructure={openStructurePreview}
            onEdit2DStructure={(nodeId) => {
              structureEditorReturnFocusRef.current = null
              setStructureEditorNodeId(nodeId)
            }}
            onReset2DStructure={resetNodeManualStructure}
            onOpenSourceFile={openSourceFileInSystemApp}
            onHydrateSourceParse={hydrateSourceParseForStructure}
            comparisonControlsHostRef={setComparisonControlsHost}
            comparisonBodyHostRef={setComparisonSidebarHost}
            hasComparisonControls={comparing && comparisonHasRoute}
            width={rightSidebarWidth}
            minWidth={rightSidebarMinWidth}
            maxWidth={rightSidebarMaxWidth}
            onResizePointerDown={startRightSidebarResize}
            onResizeStep={setClampedRightSidebarWidth}
          /> : null}
        </div>
      </main>
      {structurePreviewNode ? (
        <StructurePreviewDialog
          node={structurePreviewNode}
          file={sourceFileForNode(structurePreviewNode, files)}
          abbreviateGroups={desktopPreferences.abbreviateGroups}
          onClose={() => setStructurePreviewNodeId(null)}
          onEdit2DStructure={(nodeId, returnFocusTo) => {
            structureEditorReturnFocusRef.current = returnFocusTo ?? null
            setStructurePreviewNodeId(null)
            setStructureEditorNodeId(nodeId)
          }}
          onReset2DStructure={resetNodeManualStructure}
          onHydrateSourceParse={hydrateSourceParseForStructure}
        />
      ) : null}
      {structureEditorNode ? (
        <Molecule2DEditorDialog
          node={structureEditorNode}
          atoms={sourceCoordinatePreview(structureEditorNode, sourceFileForNode(structureEditorNode, files))?.atoms ?? []}
          abbreviateGroups={desktopPreferences.abbreviateGroups}
          returnFocusTo={structureEditorReturnFocusRef.current}
          onClose={() => {
            setStructureEditorNodeId(null)
            structureEditorReturnFocusRef.current = null
          }}
          onSave={saveNodeManualStructure}
        />
      ) : null}
      {importIssueDialog ? (
        <ImportIssueDialog
          issue={importIssueDialog}
          onClose={() => setImportIssueDialog(null)}
        />
      ) : null}
      {candidateReview && !candidateReviewBlocked ? (
        <CandidateReviewSheet
          key={candidateReview.id}
          review={candidateReview}
          busy={candidateRegisterBusy}
          onToggleCandidate={toggleCandidateSelection}
          onClose={closeCandidateReview}
          onRegisterSelected={() => registerCandidateReview("selected")}
          onRegisterAll={() => registerCandidateReview("all")}
        />
      ) : null}
    </div>
  )
}

function ImportIssueDialog({ issue, onClose }: { issue: ImportIssueDialogState; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent role="alertdialog" aria-describedby={undefined}>
        <header className="flex items-center justify-between gap-2">
          <DialogTitle>{issue.title}</DialogTitle>
          <Button variant="ghost" size="icon-sm" aria-label="Close import error" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </Button>
        </header>
          <article aria-label="Import errors">
            <ul className="m-0 grid list-none gap-2 p-0">
              {issue.entries.slice(0, 6).map((entry) => (
                <li className="grid gap-1 wrap-anywhere" key={`${entry.fileName}-${entry.code}`}>
                  <strong>{entry.fileName}</strong>
                  <span className="text-muted-foreground">{entry.message}</span>
                </li>
              ))}
            </ul>
            {issue.entries.length > 6 ? (
              <small>{issue.entries.length - 6} more files failed.</small>
            ) : null}
          </article>
      </DialogContent>
    </Dialog>
  )
}

function projectSaveInput(project: ProjectSummary, snapshot: ProjectWorkspaceSnapshot, lifecycleGeneration: number): ProjectSaveInput {
  return {
    project, files: snapshot.files, canvases: snapshot.canvases, activeCanvasId: snapshot.activeCanvasId,
    energySettings: snapshot.energySettings,
    lifecycleGeneration,
  }
}

function importIssueDialogEntries(files: ImportSourceFile[]): ImportIssueDialogState["entries"] {
  return files.flatMap((file) => {
    const warning = file.parse?.warnings.find((item) => shouldShowImportIssueDialog(item.code))
      ?? desktopImportParseRejectionWarning(file)
    if (!warning || warning.code === "source_import_superseded") return []
    return [{
      fileName: file.name,
      code: warning.code,
      message: warning.message,
    }]
  })
}

function shouldShowImportIssueDialog(code: string): boolean {
  return code === "unsupported_format"
    || code === "source_materialize_failed"
    || code === "full_file_read_failed"
    || code === "import_preview_missing"
    || code === "import_preview_failed"
}

function firstImportParseFailureWarning(file: ImportSourceFile): { code: string; message: string } | undefined {
  const warning = file.parse?.warnings.find((item) => !sourceParsePendingWarningCodes.has(item.code))
    ?? file.parse?.warnings[0]
  if (warning) return warning
  if (!file.parse) {
    return {
      code: "import_preview_missing",
      message: "The desktop parser did not return import data for this file.",
    }
  }
  return {
    code: "import_parse_failed",
    message: "The desktop parser could not parse this file.",
  }
}

function desktopImportParseRejectionWarning(file: ImportSourceFile): { code: string; message: string } | undefined {
  const parse = file.parse
  if (!parse) {
    return {
      code: "import_preview_missing",
      message: "The desktop parser did not return import data for this file.",
    }
  }
  const rejectedWarning = parse.warnings.find((warning) => desktopImportRejectedWarningCodes.has(warning.code))
  if (rejectedWarning) return rejectedWarning
  if (parse.terminationStatus === "error") {
    return {
      code: "calculation_error_termination",
      message: parse.terminationLabel && parse.terminationLabel !== "error"
        ? `Calculation ended with ${parse.terminationLabel}.`
        : "Calculation output ended with error termination.",
    }
  }
  if (parse.terminationStatus === "running") {
    return {
      code: "calculation_incomplete",
      message: "Calculation output is incomplete or still running.",
    }
  }
  if (!parse.parsed) return firstImportParseFailureWarning(file)
  return undefined
}

function projectCreationFailureValidation(error: unknown): ProjectValidationPayload {
  return {
    valid: false,
    summary: {},
    issues: [{
      severity: "error",
      code: "project_create_failed",
      message: `Could not create project: ${error instanceof Error ? error.message : String(error)}`,
    }],
  }
}

function projectForgetFailureValidation(projectLabel: string): ProjectValidationPayload {
  return {
    valid: false,
    summary: { projectLabel },
    issues: [{
      severity: "error",
      code: "project_forget_failed",
      message: `${projectLabel} was not removed because RxnCanvas could not update Recent Projects. Try removing it again.`,
    }],
  }
}

function nextCanvasLabel(projectLabel: string, tabs: CanvasTabState[]): string {
  const base = projectLabel.trim() || "Untitled Study"
  if (!tabs.some((tab) => tab.label === base)) return base
  let index = 1
  while (tabs.some((tab) => tab.label === `${base} ${index}`)) index += 1
  return `${base} ${index}`
}

function canvasTabSnapshotFromWorkspace(snapshot: ProjectWorkspaceSnapshot): CanvasTabSnapshot {
  return {
    nodes: snapshot.nodes,
    edges: snapshot.edges,
    barriers: snapshot.barriers,
    annotations: snapshot.annotations,
    comparisonAnnotations: snapshot.comparisonAnnotations,
    viewport: snapshot.viewport,
    selectedNodeIds: snapshot.selectedNodeIds,
    selectedEdgeIds: snapshot.selectedEdgeIds,
    selectedBarrierIds: snapshot.selectedBarrierIds,
  }
}

function buildEnergyRowsSignature(
  nodes: FlowNode[],
  edges: FlowEdge[],
  options: EnergyDisplayOptions,
): string {
  const edgeSignature = edges.map((edge) => `${edge.id}:${edge.sourceId}:${edge.targetId}:${edge.label}:${edge.stepRole ?? ""}:${edge.pathEdgeId ?? ""}`).join("|")
  const nodeSignature = nodes.map((node) => [
    node.id,
    node.label,
    node.kind,
    node.pathRole ?? "",
    node.formula,
    node.energyGas ?? "",
    node.energySolution ?? "",
    node.energyUnit,
    node.coefficient ?? "",
    node.charge ?? "",
    node.spinMultiplicity ?? "",
    node.sourceFileId ?? "",
    node.sourceCandidateId ?? "",
    node.sourceObjectIndex ?? "",
    node.parserId ?? "",
    node.parserVersion ?? "",
    node.manualStructureKet ?? "",
    node.manualStructureMolfile ?? "",
    node.manualStructureCdxml ?? "",
    JSON.stringify(node.energyTable ?? null),
    JSON.stringify(node.corrections ?? []),
  ].join("~")).join("||")
  return `${options.baselineNodeId ?? ""}#${options.energySource}#${options.outputUnit}#${edgeSignature}#${nodeSignature}`
}

function desktopImportFailureShouldRemovePlaceholder(file: ImportSourceFile): boolean {
  return file.projectSourceReparse !== true && Boolean(desktopImportParseRejectionWarning(file))
}

function shouldRemoveFailedDesktopImportFile(file: SourceFile, failedImport: ImportSourceFile): boolean {
  if (file.id === failedImport.id) return true
  if (file.storedPath || file.status !== "staged") return false
  if (!sameSourceFileReplacementTarget(file, failedImport)) return false
  const parse = file.parse
  if (!parse) return true
  if (parse.parsed) return false
  return parse.warnings.some((warning) => (
    warning.code === "parse_deferred"
    || warning.code === "unsupported_format"
    || warning.code === "import_preview_failed"
    || warning.code === "import_preview_missing"
    || warning.code === "import_parse_failed"
    || warning.code === "parse_failed"
    || warning.code === "cclib_parse_empty"
    || warning.code === "cclib_parse_failed"
    || warning.code === "source_materialize_failed"
    || warning.code === "source_import_superseded"
    || warning.code === "full_file_read_failed"
  ))
}

function sameSourceFileReplacementTarget(file: SourceFile, importedFile: ImportSourceFile): boolean {
  return sourceFileDisplayGroupKey(file) === sourceFileDisplayGroupKey(importedFile)
    && sourceFileLooksLikeSolutionLog(file) === sourceFileLooksLikeSolutionLog(importedFile)
    && normalizedSourceFileName(file.name) === normalizedSourceFileName(importedFile.name)
}

function normalizedSourceFileName(name: string): string {
  return name.trim().toLowerCase()
}
