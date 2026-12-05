import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, PositionedMenu, PositionedMenuItem } from "@/components/ui/dropdown-menu"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Sidebar, SidebarGroupLabel, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem, SidebarMenuSub } from "@/components/ui/sidebar"
import { Input } from "@/components/ui/input"
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react"
import { CreateProjectForm } from "./CreateProjectForm"
import { ArrowDownAZ, Check, FilePlus2, Filter, Folder, FolderMinus, FolderOpen, FolderPlus, MoreHorizontal, PanelLeft, Plus, Search, Settings2, Trash2, UploadCloud, X } from "lucide-react"
import type { ProjectSummary, SourceFile } from "../domain/projectPackages"
import type { CanvasTabState } from "./projectCanvasState"
import {
  dataTransferHasFiles,
  filesFromDataTransfer,
  projectFileDragMimeType,
  projectFileDragPath,
  sourceFileHasPendingDesktopParse,
  sourceFileParseIssue,
  sourceFileLooksLikeParsedSolutionLog,
  sourceFileGroupsForDisplay,
  type SourceFileGroup,
  type SourceFilePairStatus,
} from "./fileDisplay"

const PROJECT_REGION_SHARE_STORAGE_KEY = "rxncanvas-project-rail-project-share"
const DEFAULT_PROJECT_REGION_SHARE = 0.35
const MIN_PROJECT_REGION_SHARE = 0.18
const MAX_PROJECT_REGION_SHARE = 0.72

type FileFilterMode = "all" | "ready" | "attention" | "missing-pair" | "parse-error" | "parsing"
type FileSortMode = "project" | "name" | "kind" | "status"
type FileToolMode = "search" | "filter" | "sort"

function clampProjectRegionShare(value: number): number {
  return Math.round(Math.min(MAX_PROJECT_REGION_SHARE, Math.max(MIN_PROJECT_REGION_SHARE, value)) * 100) / 100
}

function initialProjectRegionShare(): number {
  if (typeof window === "undefined" || typeof window.localStorage?.getItem !== "function") {
    return DEFAULT_PROJECT_REGION_SHARE
  }
  const storedValue = window.localStorage.getItem(PROJECT_REGION_SHARE_STORAGE_KEY)
  if (storedValue === null) return DEFAULT_PROJECT_REGION_SHARE
  const storedShare = Number(storedValue)
  return Number.isFinite(storedShare) ? clampProjectRegionShare(storedShare) : DEFAULT_PROJECT_REGION_SHARE
}

export type FileSelectionOptions = {
  additive?: boolean
  range?: boolean
}

const FILE_FILTER_LABELS: Record<FileFilterMode, string> = {
  all: "All files",
  ready: "Ready",
  attention: "Needs attention",
  "missing-pair": "Missing pair",
  parsing: "Parsing",
  "parse-error": "Parse errors",
}

export const ProjectRail = memo(function ProjectRail({
  collapsed = false,
  isMacDesktop = false,
  onCollapse,
  projects,
  activeProjectId,
  files,
  selectedFileIds,
  onCreateProject,
  onOpenProject,
  onDeleteProject,
  onOpenProjectPackage,
  onImportFiles,
  onDropProjectFiles,
  onSelectFile,
  onDeleteFiles,
  canvases = [],
  activeCanvasId,
  onSelectCanvas,
  onCreateCanvas,
  onDeleteCanvas,
  onOpenSettings,
  width,
  minWidth,
  maxWidth,
  onResizePointerDown,
  onResizeStep,
}: {
  collapsed?: boolean
  isMacDesktop?: boolean
  onCollapse?: () => void
  projects: ProjectSummary[]
  activeProjectId: string
  files: SourceFile[]
  selectedFileIds: string[]
  onCreateProject: (label?: string) => boolean | void | Promise<boolean | void>
  onOpenProject: (projectId: string) => void
  onDeleteProject: (projectId: string) => void
  onOpenProjectPackage: () => void | Promise<void>
  onImportFiles: (projectId?: string) => void
  onDropProjectFiles: (projectId: string, files: File[]) => void
  onSelectFile: (fileId: string, options?: FileSelectionOptions) => void
  onDeleteFiles: (fileIds: string[]) => void
  canvases?: CanvasTabState[]
  activeCanvasId?: string
  onSelectCanvas?: (canvasId: string) => void
  onCreateCanvas?: (projectId?: string) => void
  onDeleteCanvas?: (canvasId: string) => void
  onOpenSettings?: (trigger: HTMLButtonElement) => void
  width?: number
  minWidth?: number
  maxWidth?: number
  onResizePointerDown?: (event: PointerEvent<HTMLElement>) => void
  onResizeStep?: (nextWidth: number) => void
}) {
  const [projectCreatorOpen, setProjectCreatorOpen] = useState(false)
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false)
  const [projectActionId, setProjectActionId] = useState<string | null>(null)
  const [canvasActionId, setCanvasActionId] = useState<string | null>(null)
  const [deleteConfirmProjectId, setDeleteConfirmProjectId] = useState<string | null>(null)
  const [fileContextMenu, setFileContextMenu] = useState<FileContextMenuState | null>(null)
  const [fileToolOpen, setFileToolOpen] = useState<Exclude<FileToolMode, "search"> | null>(null)
  const [fileSearchOpen, setFileSearchOpen] = useState(false)
  const [projectRegionShare, setProjectRegionShare] = useState(initialProjectRegionShare)
  const railRef = useRef<HTMLElement | null>(null)
  const workspaceTrigger = useRef<HTMLButtonElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const selectedFileSet = useMemo(() => new Set(selectedFileIds), [selectedFileIds])
  const fileGroups = useMemo(() => sourceFileGroupsForDisplay(files), [files])
  const [fileSearchQuery, setFileSearchQuery] = useState("")
  const [fileFilterMode, setFileFilterMode] = useState<FileFilterMode>("all")
  const [fileSortMode, setFileSortMode] = useState<FileSortMode>("project")
  const visibleFileGroups = useMemo(() => {
    const query = normalizedFileSearchQuery(fileSearchQuery)
    return fileGroups
      .filter((group) => sourceFileGroupMatchesFilter(group, fileFilterMode))
      .filter((group) => sourceFileGroupMatchesQuery(group, query))
      .sort((left, right) => sourceFileGroupCompare(left, right, fileSortMode))
  }, [fileFilterMode, fileGroups, fileSearchQuery, fileSortMode])
  const selectedFileGroupFiles = useMemo(() => fileGroups
    .filter((group) => group.files.some((file) => selectedFileSet.has(file.id)))
    .flatMap((group) => group.files), [fileGroups, selectedFileSet])
  const railStyle = useMemo(() => ({
    "--rxncanvas-project-region-share": `${Math.round(projectRegionShare * 100)}%`,
  } as CSSProperties), [projectRegionShare])

  useEffect(() => {
    if (fileSearchOpen) searchInputRef.current?.focus()
  }, [fileSearchOpen])

  useEffect(() => {
    if (typeof window.localStorage?.setItem !== "function") return
    window.localStorage.setItem(PROJECT_REGION_SHARE_STORAGE_KEY, String(projectRegionShare))
  }, [projectRegionShare])

  useEffect(() => {
    const projectIds = new Set(projects.map((project) => project.id))
    const canvasIds = new Set(canvases.map((canvas) => canvas.id))
    if (projectActionId && !projectIds.has(projectActionId)) setProjectActionId(null)
    if (canvasActionId && !canvasIds.has(canvasActionId)) setCanvasActionId(null)
    if (deleteConfirmProjectId && !projectIds.has(deleteConfirmProjectId)) setDeleteConfirmProjectId(null)
    if (fileContextMenu && !fileContextMenu.fileIds.some((fileId) => files.some((file) => file.id === fileId))) {
      setFileContextMenu(null)
    }
  }, [canvasActionId, canvases, deleteConfirmProjectId, fileContextMenu, files, projectActionId, projects])

  useEffect(() => {
    if (!projectCreatorOpen) return
    const closeOnOutsidePointer = (event: globalThis.PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (!railRef.current?.contains(target)) setProjectCreatorOpen(false)
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        setProjectCreatorOpen(false)
        workspaceTrigger.current?.focus()
      }
    }

    document.addEventListener("pointerdown", closeOnOutsidePointer, true)
    document.addEventListener("keydown", closeOnEscape)
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer, true)
      document.removeEventListener("keydown", closeOnEscape)
    }
  }, [projectCreatorOpen])

  const openFileContextMenu = (group: SourceFileGroup, event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    setWorkspaceMenuOpen(false)
    setProjectActionId(null)
    setCanvasActionId(null)
    setDeleteConfirmProjectId(null)
    setFileToolOpen(null)

    const groupIsSelected = group.files.some((file) => selectedFileSet.has(file.id))
    const actionFiles = groupIsSelected && selectedFileGroupFiles.length > 0 ? selectedFileGroupFiles : group.files
    if (!groupIsSelected) onSelectFile(group.primaryFile.id)

    const fileIds = Array.from(new Set(actionFiles.map((file) => file.id)))
    setFileContextMenu({
      x: event.clientX,
      y: event.clientY,
      fileIds,
      label: fileIds.length === 1 ? group.displayName : `${fileIds.length} files`,
    })
  }

  const resizeSidebarFromKeyboard = (event: KeyboardEvent<HTMLElement>) => {
    if (!onResizeStep || typeof width !== "number") return
    if (event.key === "ArrowRight") {
      event.preventDefault()
      onResizeStep(width + 12)
    } else if (event.key === "ArrowLeft") {
      event.preventDefault()
      onResizeStep(width - 12)
    } else if (event.key === "Home" && typeof minWidth === "number") {
      event.preventDefault()
      onResizeStep(minWidth)
    } else if (event.key === "End" && typeof maxWidth === "number") {
      event.preventDefault()
      onResizeStep(maxWidth)
    }
  }

  const resizeProjectRegionsFromKeyboard = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault()
      setProjectRegionShare((current) => clampProjectRegionShare(current + 0.04))
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      setProjectRegionShare((current) => clampProjectRegionShare(current - 0.04))
    } else if (event.key === "Home") {
      event.preventDefault()
      setProjectRegionShare(MIN_PROJECT_REGION_SHARE)
    } else if (event.key === "End") {
      event.preventDefault()
      setProjectRegionShare(MAX_PROJECT_REGION_SHARE)
    }
  }

  const startProjectRegionResize = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    const rail = railRef.current
    const railBody = rail?.querySelector<HTMLElement>(".project-rail-body") ?? rail
    const projectsRegion = rail?.querySelector<HTMLElement>(".project-rail-region-projects")
    const filesRegion = rail?.querySelector<HTMLElement>(".project-rail-region-files")
    if (!railBody || !projectsRegion || !filesRegion) return

    event.preventDefault()
    const startY = event.clientY
    const startProjectHeight = projectsRegion.getBoundingClientRect().height
    const totalRegionHeight = startProjectHeight + filesRegion.getBoundingClientRect().height
    const minimumProjectHeight = 74
    const maximumProjectHeight = Math.max(minimumProjectHeight, totalRegionHeight - 96)
    const bodyStyles = window.getComputedStyle(railBody)
    const railContentHeight = Math.max(
      1,
      railBody.clientHeight - Number.parseFloat(bodyStyles.paddingTop) - Number.parseFloat(bodyStyles.paddingBottom),
    )

    document.body.classList.add("is-resizing-project-rail-sections")
    const moveProjectRegion = (moveEvent: globalThis.PointerEvent) => {
      const nextHeight = Math.min(
        maximumProjectHeight,
        Math.max(minimumProjectHeight, startProjectHeight + moveEvent.clientY - startY),
      )
      setProjectRegionShare(clampProjectRegionShare(nextHeight / railContentHeight))
    }
    const stopProjectRegionResize = () => {
      document.body.classList.remove("is-resizing-project-rail-sections")
      window.removeEventListener("pointermove", moveProjectRegion)
      window.removeEventListener("pointerup", stopProjectRegionResize)
      window.removeEventListener("pointercancel", stopProjectRegionResize)
    }
    window.addEventListener("pointermove", moveProjectRegion)
    window.addEventListener("pointerup", stopProjectRegionResize)
    window.addEventListener("pointercancel", stopProjectRegionResize)
  }

  const fileCountLabel = fileGroups.length > 0
    ? visibleFileGroups.length !== fileGroups.length
      ? `${visibleFileGroups.length}/${fileGroups.length}`
      : String(fileGroups.length)
    : undefined

  return (
    <>
      <Sidebar
        className={`project-rail${collapsed ? " is-collapsed" : ""}`}
        aria-label="Project rail"
        aria-hidden={collapsed || undefined}
        inert={collapsed || undefined}
        ref={railRef}
        style={railStyle}
      >
        <header className="project-rail-topbar">
          <span className="project-rail-traffic-spacer" aria-hidden="true" />
          {onCollapse ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="project-rail-collapse"
              aria-label="Collapse project sidebar"
              title="Collapse project sidebar"
              aria-pressed={!collapsed}
              onClick={onCollapse}
            >
              <PanelLeft size={16} />
            </Button>
          ) : null}
        </header>

        <div className="project-rail-brand-row" data-macos-desktop={isMacDesktop || undefined}>
          <img
            src="./favicon.svg"
            alt=""
            aria-hidden="true"
            width={24}
            height={24}
            draggable={false}
            className="project-rail-brand-icon"
          />
          <span className="project-rail-brand" title="RxnCanvas">RxnCanvas</span>
        </div>

        <div className="project-rail-body">
          <div className="project-rail-region project-rail-region-projects">
            <RailSection
              title="Projects"
              count={projects.length > 1 ? String(projects.length) : undefined}
              headingActions={<DropdownMenu modal={false} open={workspaceMenuOpen} onOpenChange={open => { setFileToolOpen(null); setWorkspaceMenuOpen(open) }}>
                <DropdownMenuTrigger asChild><Button ref={workspaceTrigger} variant="ghost" size="icon-xs" aria-label="Workspace actions" title="Workspace actions"><Plus size={15} /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end" aria-label="Workspace actions" onCloseAutoFocus={event => { if (railRef.current?.querySelector('form')) event.preventDefault() }}>
                  <DropdownMenuGroup>
                    <DropdownMenuItem onSelect={() => setProjectCreatorOpen(true)}><FolderPlus size={15} />New project</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void onOpenProjectPackage()}><FolderOpen size={15} />Open project…</DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>}
            >
              {projectCreatorOpen ? (
                <CreateProjectForm compact onCreate={onCreateProject} onCancel={() => { setProjectCreatorOpen(false); workspaceTrigger.current?.focus() }} />
              ) : null}
              {projects.map((project) => {
                const active = project.id === activeProjectId
                return (
                  <div key={project.id} className="project-rail-project-group">
                    <ProjectRailItem
                      project={project}
                      active={active}
                      menuOpen={projectActionId === project.id}
                      confirmOpen={deleteConfirmProjectId === project.id}
                      onOpen={() => {
                        setProjectActionId(null)
                        setCanvasActionId(null)
                        setDeleteConfirmProjectId(null)
                        onOpenProject(project.id)
                      }}
                      onMenuChange={open => {
                        if (open) { setCanvasActionId(null); setDeleteConfirmProjectId(null) }
                        setProjectActionId(open ? project.id : null)
                      }}
                      onCreateCanvas={() => {
                        setProjectActionId(null)
                        setCanvasActionId(null)
                        setDeleteConfirmProjectId(null)
                        onCreateCanvas?.(project.id)
                      }}
                      onDropFiles={(droppedFiles) => {
                        setProjectActionId(null)
                        setCanvasActionId(null)
                        setDeleteConfirmProjectId(null)
                        onDropProjectFiles(project.id, droppedFiles)
                      }}
                      onRequestDelete={() => {
                        setProjectActionId(null)
                        setCanvasActionId(null)
                        setDeleteConfirmProjectId(project.id)
                      }}
                      onCancelDelete={() => setDeleteConfirmProjectId(null)}
                      onConfirmDelete={() => {
                        setDeleteConfirmProjectId(null)
                        onDeleteProject(project.id)
                      }}
                    />
                    {active && canvases.length > 1 ? (
                      <SidebarMenuSub className="project-canvas-list" aria-label={`${project.label} canvases`}>
                        {canvases.map((canvas) => (
                          <SidebarMenuItem
                            key={canvas.id}
                            className="project-canvas-row-shell"
                            active={canvas.id === activeCanvasId}
                            open={canvasActionId === canvas.id}
                          >
                            <SidebarMenuButton
                              className="project-canvas-row h-6.5"
                              aria-current={canvas.id === activeCanvasId ? "true" : undefined}
                              onClick={() => {
                                setProjectActionId(null)
                                setCanvasActionId(null)
                                setDeleteConfirmProjectId(null)
                                onSelectCanvas?.(canvas.id)
                              }}
                            >
                              <span>{canvas.label}</span>
                            </SidebarMenuButton>
                            <DropdownMenu modal={false} open={canvasActionId === canvas.id} onOpenChange={open => setCanvasActionId(open ? canvas.id : null)}>
                            <DropdownMenuTrigger asChild><SidebarMenuAction
                              className="project-canvas-more size-6"
                              aria-label={`Canvas actions for ${canvas.label}`}
                              title={`Canvas actions for ${canvas.label}`}
                            >
                              <MoreHorizontal size={14} />
                            </SidebarMenuAction></DropdownMenuTrigger>
                              <DropdownMenuContent align="end" aria-label={`Actions for ${canvas.label}`}><DropdownMenuGroup>
                                <DropdownMenuItem destructive onSelect={() => onDeleteCanvas?.(canvas.id)}>
                                  <Trash2 size={14} />
                                  <span>Delete canvas</span>
                                </DropdownMenuItem>
                              </DropdownMenuGroup></DropdownMenuContent>
                            </DropdownMenu>
                          </SidebarMenuItem>
                        ))}
                      </SidebarMenuSub>
                    ) : null}
                  </div>
                )
              })}
            </RailSection>
          </div>

          <div
            className="project-rail-section-resizer"
            role="separator"
            aria-label="Resize Projects and Files panels"
            aria-orientation="horizontal"
            aria-valuemin={Math.round(MIN_PROJECT_REGION_SHARE * 100)}
            aria-valuemax={Math.round(MAX_PROJECT_REGION_SHARE * 100)}
            aria-valuenow={Math.round(projectRegionShare * 100)}
            tabIndex={0}
            title="Drag to resize Projects and Files"
            onDoubleClick={() => setProjectRegionShare(DEFAULT_PROJECT_REGION_SHARE)}
            onPointerDown={startProjectRegionResize}
            onKeyDown={resizeProjectRegionsFromKeyboard}
          />

          <div className="project-rail-region project-rail-region-files">
            <RailSection
              title="Files"
              count={fileCountLabel}
              onDropFiles={activeProjectId ? (droppedFiles) => onDropProjectFiles(activeProjectId, droppedFiles) : undefined}
              headingActions={(
                <>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className={fileSearchOpen || fileSearchQuery.length > 0 ? "has-active-filter" : undefined}
                    aria-label="Search files"
                    title="Search files"
                    aria-pressed={fileSearchOpen}
                    onClick={() => {
                      setFileToolOpen(null)
                      setFileSearchOpen((open) => !open)
                    }}
                  >
                    <Search size={14} />
                  </Button>
                  <DropdownMenu modal={false} open={fileToolOpen === "filter"} onOpenChange={open => setFileToolOpen(open ? "filter" : null)}>
                  <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-xs"
                    className={fileFilterMode !== "all" ? "has-active-filter" : undefined}
                    aria-label="Filter files"
                    title="Filter files"
                  >
                    <Filter size={14} />
                  </Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end" aria-label="Filter files"><FileFilterMenu groups={fileGroups} filterMode={fileFilterMode} onSelect={setFileFilterMode} /></DropdownMenuContent>
                  </DropdownMenu>
                  <DropdownMenu modal={false} open={fileToolOpen === "sort"} onOpenChange={open => setFileToolOpen(open ? "sort" : null)}>
                  <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-xs"
                    className={fileSortMode !== "project" ? "has-active-filter" : undefined}
                    aria-label="Sort files"
                    title="Sort files"
                  >
                    <ArrowDownAZ size={14} />
                  </Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end" aria-label="Sort files"><FileSortMenu sortMode={fileSortMode} onSelect={setFileSortMode} /></DropdownMenuContent>
                  </DropdownMenu>
                  <Button variant="ghost" size="icon-xs"
                    disabled={!activeProjectId}
                    aria-label="Import files"
                    title="Import files"
                    onClick={() => {
                      setFileToolOpen(null)
                      onImportFiles(activeProjectId)
                    }}
                  >
                    <UploadCloud size={15} />
                  </Button>
                </>
              )}
              beforeList={fileSearchOpen || fileSearchQuery.length > 0 || fileFilterMode !== "all" ? (
                <div className="project-rail-file-controls">
                  {fileSearchOpen || fileSearchQuery.length > 0 ? (
                    <div className="project-rail-search-bar">
                      <Search size={12} className="project-rail-search-icon" aria-hidden="true" />
                      <Input
                        ref={searchInputRef}
                        compact
                        type="search"
                        className="project-rail-search-input"
                        aria-label="Search files"
                        value={fileSearchQuery}
                        placeholder="Search files…"
                        onChange={(event) => setFileSearchQuery(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") {
                            event.stopPropagation()
                            setFileSearchQuery("")
                            setFileSearchOpen(false)
                          }
                        }}
                      />
                      {fileSearchQuery.length > 0 ? (
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          className="size-5 rounded-[4px]"
                          aria-label="Clear file search"
                          onClick={() => setFileSearchQuery("")}
                        >
                          <X size={12} />
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                  {fileFilterMode !== "all" ? (
                    <div className="project-rail-active-filter">
                      <span>{FILE_FILTER_LABELS[fileFilterMode]}</span>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="size-4.5 rounded-[4px]"
                        aria-label="Clear file filter"
                        title="Clear filter"
                        onClick={() => setFileFilterMode("all")}
                      >
                        <X size={11} />
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            >
              {files.length === 0 ? (
                <p className="rail-empty">No local files</p>
              ) : visibleFileGroups.length === 0 ? (
                <p className="rail-empty">No matching files</p>
              ) : visibleFileGroups.map((group) => (
                <ProjectFileRow
                  key={group.id}
                  group={group}
                  selected={group.files.some((file) => selectedFileSet.has(file.id))}
                  selectedGroupFiles={selectedFileGroupFiles}
                  onSelect={onSelectFile}
                  onOpenContextMenu={openFileContextMenu}
                />
              ))}
            </RailSection>
          </div>
        </div>

        {onOpenSettings ? (
          <div className="project-rail-footer">
            <SidebarMenuButton
              className="project-rail-settings"
              aria-label="Settings"
              title="Settings"
              onClick={(event) => onOpenSettings(event.currentTarget)}
            >
              <Settings2 size={15} aria-hidden="true" />
              <span>Settings</span>
            </SidebarMenuButton>
          </div>
        ) : null}
      </Sidebar>
      {!collapsed && onResizePointerDown ? (
        <div
          className="project-rail-resize-handle"
          role="separator"
          aria-label="Resize project sidebar"
          aria-orientation="vertical"
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={width}
          tabIndex={0}
          title="Drag to resize project sidebar"
          onPointerDown={onResizePointerDown}
          onKeyDown={resizeSidebarFromKeyboard}
        />
      ) : null}
      {fileContextMenu && <PositionedMenu x={fileContextMenu.x} y={fileContextMenu.y} label={`File actions for ${fileContextMenu.label}`} onClose={() => setFileContextMenu(null)}>
          <PositionedMenuItem destructive onSelect={() => onDeleteFiles(fileContextMenu.fileIds)}>
            <Trash2 size={14} aria-hidden="true" />
            <span>Delete file and nodes</span>
          </PositionedMenuItem>
        </PositionedMenu>}
    </>
  )

})

type FileContextMenuState = {
  x: number
  y: number
  fileIds: string[]
  label: string
}

function ProjectRailItem({
  project,
  active,
  menuOpen,
  confirmOpen,
  onOpen,
  onMenuChange,
  onCreateCanvas,
  onDropFiles,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: {
  project: ProjectSummary
  active: boolean
  menuOpen: boolean
  confirmOpen: boolean
  onOpen: () => void
  onMenuChange: (open: boolean) => void
  onCreateCanvas: () => void
  onDropFiles: (files: File[]) => void
  onRequestDelete: () => void
  onCancelDelete: () => void
  onConfirmDelete: () => void
}) {
  const actionButtonRef = useRef<HTMLButtonElement | null>(null)

  const acceptDroppedFiles = (event: DragEvent<HTMLDivElement>) => {
    if (!dataTransferHasFiles(event.dataTransfer)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "copy"
  }

  const importDroppedFiles = (event: DragEvent<HTMLDivElement>) => {
    const droppedFiles = filesFromDataTransfer(event.dataTransfer)
    if (droppedFiles.length === 0) return
    event.preventDefault()
    onDropFiles(droppedFiles)
  }

  return (
    <SidebarMenuItem
      className="project-rail-item"
      active={active}
      open={menuOpen || confirmOpen}
      onDragOver={acceptDroppedFiles}
      onDrop={importDroppedFiles}
    >
      <SidebarMenuButton
        className="project-rail-main"
        aria-label={`${project.label} ${project.meta}`}
        aria-current={active ? "true" : undefined}
        onClick={onOpen}
      >
        <Folder size={15} />
        <span>{project.label}</span>
      </SidebarMenuButton>
      <DropdownMenu modal={false} open={menuOpen} onOpenChange={onMenuChange}><DropdownMenuTrigger asChild><SidebarMenuAction
        ref={actionButtonRef}
        className="project-rail-action"
        aria-label={`Project actions for ${project.label}`}
        title="Project actions"
      >
        <MoreHorizontal size={15} />
      </SidebarMenuAction></DropdownMenuTrigger>
        <DropdownMenuContent align="end" aria-label={`Project actions for ${project.label}`} onCloseAutoFocus={event => { if (confirmOpen) event.preventDefault() }}><DropdownMenuGroup>
          <DropdownMenuItem onSelect={onCreateCanvas}>
            <Plus size={14} />
            <span>New canvas</span>
          </DropdownMenuItem>
          <DropdownMenuItem destructive onSelect={onRequestDelete}>
            <FolderMinus size={14} />
            <span>Remove from sidebar</span>
          </DropdownMenuItem>
        </DropdownMenuGroup></DropdownMenuContent>
      </DropdownMenu>
      {confirmOpen ? (
        <Dialog open onOpenChange={open => { if (!open) onCancelDelete() }}>
          <DialogContent role="alertdialog" returnFocusTo={actionButtonRef.current}>
          <DialogTitle>Remove “{project.label}” from the sidebar?</DialogTitle>
          <DialogDescription className="m-0 text-muted-foreground">
            Removes this project, its canvases, and imported log registrations from the current sidebar.
          </DialogDescription>
          <small>Original source files and saved .rxncanvas files on disk are not deleted.</small>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={onCancelDelete}>Cancel</Button>
            <Button variant="destructive" onClick={onConfirmDelete}>Remove from sidebar</Button>
          </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </SidebarMenuItem>
  )
}

function FileFilterMenu({
  groups,
  filterMode,
  onSelect,
}: {
  groups: SourceFileGroup[]
  filterMode: FileFilterMode
  onSelect: (mode: FileFilterMode) => void
}) {
  const counts = useMemo(() => {
    const tally: Record<SourceFilePairStatus, number> = {
      ready: 0,
      parsing: 0,
      "missing-pair": 0,
      "parse-error": 0,
    }
    for (const group of groups) tally[group.pairStatus] += 1
    return tally
  }, [groups])
  const options: { mode: FileFilterMode; label: string; count: number; tone: string }[] = [
    { mode: "all", label: "All files", count: groups.length, tone: "is-neutral" },
    { mode: "ready", label: "Ready", count: counts.ready, tone: "is-ready" },
    { mode: "attention", label: "Needs attention", count: groups.length - counts.ready, tone: "is-attention" },
    { mode: "missing-pair", label: "Missing pair", count: counts["missing-pair"], tone: "is-missing" },
    { mode: "parsing", label: "Parsing", count: counts.parsing, tone: "is-parsing" },
    { mode: "parse-error", label: "Parse errors", count: counts["parse-error"], tone: "is-error" },
  ]
  return (
    <DropdownMenuRadioGroup value={filterMode}>
      {options.map((option) => {
        const active = filterMode === option.mode
        return (
          <DropdownMenuRadioItem value={option.mode}
            key={option.mode}
            aria-label={`${option.label} ${option.count}`}
            onSelect={() => onSelect(active ? "all" : option.mode)}
          >
            <span className="source-browser-menu-check" aria-hidden="true">
              {active ? <Check size={12} /> : null}
            </span>
            <span className="source-browser-menu-label">
              <i className={`source-browser-status-dot ${option.tone}`} aria-hidden="true" />
              {option.label}
            </span>
            <span className="source-browser-menu-count">{option.count}</span>
          </DropdownMenuRadioItem>
        )
      })}
    </DropdownMenuRadioGroup>
  )
}

function FileSortMenu({
  sortMode,
  onSelect,
}: {
  sortMode: FileSortMode
  onSelect: (mode: FileSortMode) => void
}) {
  const options: { mode: FileSortMode; label: string }[] = [
    { mode: "project", label: "Project order" },
    { mode: "name", label: "File name" },
    { mode: "kind", label: "File type" },
    { mode: "status", label: "Status" },
  ]
  return (
    <DropdownMenuRadioGroup value={sortMode}>
      {options.map((option) => {
        const active = sortMode === option.mode
        return (
          <DropdownMenuRadioItem value={option.mode}
            key={option.mode}
            aria-label={option.label}
            onSelect={() => onSelect(option.mode)}
          >
            <span className="source-browser-menu-check" aria-hidden="true">
              {active ? <Check size={12} /> : null}
            </span>
            <span className="source-browser-menu-label">{option.label}</span>
          </DropdownMenuRadioItem>
        )
      })}
    </DropdownMenuRadioGroup>
  )
}

function ProjectFileRow({
  group,
  selected,
  selectedGroupFiles,
  onSelect,
  onOpenContextMenu,
}: {
  group: SourceFileGroup
  selected: boolean
  selectedGroupFiles: SourceFile[]
  onSelect: (fileId: string, options?: FileSelectionOptions) => void
  onOpenContextMenu: (group: SourceFileGroup, event: MouseEvent<HTMLDivElement>) => void
}) {
  const { primaryFile } = group
  const filesForDrag = selected && selectedGroupFiles.length > 0 ? selectedGroupFiles : group.files
  const suppressNextClickRef = useRef(false)
  const dragInProgressRef = useRef(false)
  const dragGhostRef = useRef<HTMLDivElement | null>(null)
  const parsing = group.hasPendingParse
  const parseIssue = group.files.map(sourceFileParseIssue).find((issue) => issue !== null) ?? null
  const parseIssueTitle = parseIssue ? `${parseIssue.file.name}: ${parseIssue.message}` : undefined
  const missingPairTitle = group.pairStatus === "missing-pair"
    ? !group.hasGasLog && group.hasSolutionLog
      ? "No paired gas log"
      : "No paired solvation log"
    : undefined
  const fileStatusTitle = [missingPairTitle, parseIssueTitle].filter(Boolean).join(" - ") || undefined
  const fileAriaLabel = `${group.displayName} ${group.displayKind}${fileStatusTitle ? `, ${fileStatusTitle}` : ""}`

  const removeDragGhost = () => {
    dragGhostRef.current?.remove()
    dragGhostRef.current = null
  }

  useEffect(() => () => removeDragGhost(), [])

  const selectFromEvent = (event: MouseEvent<HTMLButtonElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false
      event.preventDefault()
      event.stopPropagation()
      return
    }
    onSelect(primaryFile.id, {
      additive: event.metaKey || event.ctrlKey,
      range: event.shiftKey,
    })
  }

  const startDrag = (event: DragEvent<HTMLDivElement>) => {
    dragInProgressRef.current = true
    const payloadFiles = filesForDrag.length > 0 ? filesForDrag : [primaryFile]
    const payload = payloadFiles.length === 1
      ? {
          kind: "project-file",
          projectFileId: payloadFiles[0].id,
          path: projectFileDragPath(payloadFiles[0]),
        }
      : {
          kind: "project-files",
          files: payloadFiles.map((item) => ({
            projectFileId: item.id,
            path: projectFileDragPath(item),
          })),
        }

    event.dataTransfer.effectAllowed = "copy"
    event.dataTransfer.setData(projectFileDragMimeType, JSON.stringify(payload))
    event.dataTransfer.setData("text/plain", payloadFiles.map((item) => projectFileDragPath(item)).join("\n"))

    removeDragGhost()
    const ghost = document.createElement("div")
    ghost.className = "project-file-drag-ghost"
    ghost.setAttribute("aria-hidden", "true")

    const sourceIcon = event.currentTarget.querySelector<HTMLElement>(".project-file-kind-icon")
    if (sourceIcon) {
      const icon = sourceIcon.cloneNode(true)
      if (icon instanceof HTMLElement) {
        icon.className = `project-file-drag-ghost-icon kind-${group.displayKind.toLowerCase()}`
      }
      ghost.append(icon)
    }

    const label = document.createElement("span")
    label.className = "project-file-drag-ghost-label"
    label.textContent = selected && selectedGroupFiles.length > group.files.length
      ? selectedGroupFiles.map((item) => item.name).join(", ")
      : group.displayName
    ghost.append(label)

    document.body.append(ghost)
    dragGhostRef.current = ghost
    if (typeof event.dataTransfer.setDragImage === "function") {
      event.dataTransfer.setDragImage(ghost, 18, 18)
    }
  }

  const armDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.draggable = true
  }

  const disarmDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragInProgressRef.current) return
    event.currentTarget.draggable = false
  }

  const cancelDrag = (event: PointerEvent<HTMLDivElement>) => {
    dragInProgressRef.current = false
    event.currentTarget.draggable = false
    removeDragGhost()
  }

  const finishDrag = (event: DragEvent<HTMLDivElement>) => {
    dragInProgressRef.current = false
    event.currentTarget.draggable = false
    removeDragGhost()
  }

  return (
    <SidebarMenuItem
      className={`project-file-card${parsing ? " is-parsing" : ""}`}
      active={selected}
      draggable={false}
      onContextMenu={(event) => onOpenContextMenu(group, event)}
      onPointerDown={armDrag}
      onPointerUp={disarmDrag}
      onPointerCancel={cancelDrag}
      onPointerEnter={(event) => {
        if (event.buttons === 0) cancelDrag(event)
      }}
      onDragStart={startDrag}
      onDragEnd={finishDrag}
    >
      <SidebarMenuButton
        className="project-file-main"
        aria-pressed={selected}
        aria-label={fileAriaLabel}
        title={fileStatusTitle ?? group.displayName}
        onClick={selectFromEvent}
      >
        <span
          className={`project-file-kind-icon kind-${group.displayKind.toLowerCase()}`}
          aria-hidden="true"
        >
          <FilePlus2 size={14} />
        </span>
        <span>{group.displayName}</span>
        {group.pairStatus === "parse-error" ? (
          <i
            className="project-file-phase-badges has-parse-error"
            data-status-title={parseIssueTitle}
            aria-hidden="true"
          />
        ) : group.pairStatus === "missing-pair" ? (
          <i
            className={`project-file-phase-badges${!group.hasGasLog && group.hasSolutionLog ? " has-missing-gas" : " has-missing-solution"}`}
            data-status-title={missingPairTitle}
            aria-hidden="true"
          />
        ) : null}
      </SidebarMenuButton>
      {parsing ? (
        <span
          className="project-file-progress"
          role="progressbar"
          aria-label={`Parsing ${group.displayName}`}
        >
          <span aria-hidden="true" />
        </span>
      ) : null}
    </SidebarMenuItem>
  )
}

function normalizedFileSearchQuery(query: string): string {
  return query.trim().toLowerCase()
}

function sourceFileGroupMatchesQuery(group: SourceFileGroup, query: string): boolean {
  if (!query) return true
  return sourceFileGroupSearchText(group).includes(query)
}

function sourceFileGroupSearchText(group: SourceFileGroup): string {
  return [
    group.displayName,
    group.displayKind,
    ...group.files.flatMap((file) => [
      file.name,
      file.kind,
      file.parse?.label,
      file.parse?.formula,
      file.parse?.method,
      file.parse?.solvent,
      file.parse?.parserId,
      ...(file.parse?.warnings ?? []).map((warning) => warning.code),
    ]),
  ]
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .join(" ")
    .toLowerCase()
}

function sourceFileGroupMatchesFilter(group: SourceFileGroup, mode: FileFilterMode): boolean {
  if (mode === "all") return true
  if (mode === "ready") return group.pairStatus === "ready"
  if (mode === "attention") return group.pairStatus !== "ready"
  if (mode === "missing-pair") return group.pairStatus === "missing-pair"
  if (mode === "parse-error") return group.pairStatus === "parse-error"
  return group.pairStatus === "parsing"
}

function sourceFileGroupCompare(left: SourceFileGroup, right: SourceFileGroup, mode: FileSortMode): number {
  if (mode === "name") return alphaCompare(left.displayName, right.displayName)
  if (mode === "kind") {
    return alphaCompare(left.displayKind, right.displayKind)
      || alphaCompare(left.displayName, right.displayName)
  }
  if (mode === "status") {
    return sourceFileGroupStatusRank(left) - sourceFileGroupStatusRank(right)
      || alphaCompare(left.displayName, right.displayName)
  }
  return 0
}

function sourceFileGroupStatusRank(group: SourceFileGroup): number {
  if (group.pairStatus === "parse-error") return 0
  if (group.pairStatus === "missing-pair") return 1
  if (group.pairStatus === "parsing") return 2
  return 3
}

function alphaCompare(left: string, right: string): number {
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" })
}

function RailSection({
  title,
  count,
  headingActions,
  beforeList,
  onDropFiles,
  children,
}: {
  title: string
  count?: string
  headingActions: ReactNode
  beforeList?: ReactNode
  onDropFiles?: (files: File[]) => void
  children: ReactNode
}) {
  const acceptDroppedFiles = (event: DragEvent<HTMLElement>) => {
    if (!onDropFiles) return
    if (!dataTransferHasFiles(event.dataTransfer)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "copy"
  }

  const importDroppedFiles = (event: DragEvent<HTMLElement>) => {
    if (!onDropFiles) return
    const droppedFiles = filesFromDataTransfer(event.dataTransfer)
    if (droppedFiles.length === 0) return
    event.preventDefault()
    onDropFiles(droppedFiles)
  }

  return (
    <section
      className={`rail-section${onDropFiles ? " rail-section--drop-target" : ""}`}
      onDragOver={acceptDroppedFiles}
      onDrop={importDroppedFiles}
    >
      <SidebarGroupLabel className="rail-heading" actions={headingActions}>
        <span className="rail-heading-title">
          <span>{title}</span>
          {count ? <span className="rail-heading-count">{count}</span> : null}
        </span>
      </SidebarGroupLabel>
      {beforeList}
      <div className="rail-list">{children}</div>
    </section>
  )
}
