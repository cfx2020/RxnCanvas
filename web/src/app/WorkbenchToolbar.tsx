import { Fragment, memo, type CSSProperties, type PointerEvent as ReactPointerEvent, type Ref } from "react"
import { ToolButton } from "@/components/ui/tool-button"
import { FloatingToolbar, ToolbarDivider } from "@/components/ui/toolbar"
import { TooltipProvider } from "@/components/ui/tooltip"
import {
  GripHorizontal,
  GripVertical,
  Hand,
  ImagePlus,
  LayoutDashboard,
  Maximize2,
  Minimize2,
  MousePointer2,
  Redo2,
  Type,
  Undo2,
  type LucideIcon,
} from "lucide-react"
import type { ProjectEnergySettings } from "../domain/projectPackages"
import { CanvasViewControls } from "./CanvasViewControls"
import { EnergySourceMenu } from "./EnergySourceMenu"
import type { WorkbenchViewMode } from "./projectWorkspace"
import type { ToolbarPlacement } from "./toolbarPlacement"

type ToolbarCommand = { label: string; shortcut: string; icon: LucideIcon; pressed?: boolean; disabled?: boolean; run: () => void }
type CanvasTool = "select" | "pan" | "text"

export const WorkbenchToolbar = memo(function WorkbenchToolbar({
  tool,
  viewMode,
  onSetTool,
  onSetViewMode,
  energySource,
  onEnergySourceChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  undoLabel,
  redoLabel,
  showAutoLayout = true,
  onAutoLayout,
  maximized = false,
  canToggleMaximize = true,
  onToggleMaximize,
  canUseTextTool = true,
  canInsertImage = true,
  onInsertImage,
  onExtraHostChange,
  placement,
  onDragStart,
  toolbarRef,
  style,
  inert,
}: {
  tool: CanvasTool
  viewMode: WorkbenchViewMode
  onSetTool: (tool: CanvasTool) => void
  onSetViewMode: (mode: WorkbenchViewMode) => void
  energySource: ProjectEnergySettings["energySource"]
  onEnergySourceChange: (source: ProjectEnergySettings["energySource"]) => void
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  undoLabel?: string
  redoLabel?: string
  showAutoLayout?: boolean
  onAutoLayout?: () => void
  maximized?: boolean
  canToggleMaximize?: boolean
  onToggleMaximize: () => void
  canUseTextTool?: boolean
  canInsertImage?: boolean
  onInsertImage: () => void
  onExtraHostChange?: (element: HTMLSpanElement | null) => void
  placement: ToolbarPlacement
  onDragStart: (event: ReactPointerEvent<HTMLButtonElement>) => void
  toolbarRef?: Ref<HTMLDivElement>
  style?: CSSProperties
  inert?: boolean
}) {
  const layout = placement.mode === "floating" ? "horizontal" : "vertical"
  const docked = placement.mode === "floating" ? undefined : placement.mode
  const side = placement.mode === "left" ? "right" : placement.mode === "right" ? "left" : "bottom"
  const moveLabel = docked ? "Drag toolbar away from edge" : "Move toolbar"
  const maximizeLabel = maximized ? "Restore workspace layout" : "Maximize workspace"
  const actionCommands: ToolbarCommand[] = [
    { label: undoLabel ?? "Undo canvas edit", shortcut: "Meta+Z Control+Z", icon: Undo2, disabled: !canUndo, run: onUndo },
    { label: redoLabel ?? "Redo canvas edit", shortcut: "Meta+Shift+Z Control+Y", icon: Redo2, disabled: !canRedo, run: onRedo },
    ...(showAutoLayout && onAutoLayout
      ? [{ label: "Auto layout", shortcut: "A", icon: LayoutDashboard, run: onAutoLayout }]
      : []),
    {
      label: maximizeLabel,
      shortcut: "M",
      icon: maximized ? Minimize2 : Maximize2,
      pressed: maximized,
      disabled: !canToggleMaximize,
      run: onToggleMaximize,
    },
  ]
  const commandGroups: ToolbarCommand[][] = [[
    { label: "Select tool", shortcut: "V", icon: MousePointer2, pressed: tool === "select", run: () => onSetTool("select") },
    { label: "Pan tool", shortcut: "H", icon: Hand, pressed: tool === "pan", run: () => onSetTool("pan") },
    { label: "Text tool", shortcut: "X", icon: Type, pressed: tool === "text", disabled: !canUseTextTool, run: () => onSetTool("text") },
    { label: "Insert image", shortcut: "I", icon: ImagePlus, disabled: !canInsertImage, run: onInsertImage },
  ], actionCommands]

  return (
    <TooltipProvider delayDuration={250} disableHoverableContent>
      <FloatingToolbar
        toolbarRef={toolbarRef}
        layout={layout}
        docked={docked}
        style={style}
        label="Canvas commands"
        inert={inert}
      >
        <ToolButton
          side={side}
          label={moveLabel}
          variant="ghost"
          size="tool"
          className={`toolbar-drag-handle min-w-0 rounded-control p-0 bg-(--rxn-surface-solid) text-(--rxn-ink-faint) enabled:hover:bg-muted enabled:hover:text-foreground ${layout === "vertical" ? "h-[18px] w-control" : "h-control w-[18px]"}`}
          onPointerDown={onDragStart}
        >
          {layout === "vertical" ? <GripHorizontal size={14} /> : <GripVertical size={14} />}
        </ToolButton>
        <CanvasViewControls mode={viewMode} onChange={onSetViewMode} side={side} />
        <ToolbarDivider />
        <EnergySourceMenu value={energySource} onChange={onEnergySourceChange} />
        {commandGroups.map((group, index) => <Fragment key={index}>
          <ToolbarDivider />
          {group.map(({ label, shortcut, icon: Icon, pressed, disabled, run }) =>
            <ToolButton key={label} label={label} side={side} aria-keyshortcuts={shortcut} aria-pressed={pressed} disabled={disabled} onClick={run}><Icon size={16} /></ToolButton>)}
        </Fragment>)}
        {onExtraHostChange ? <span ref={onExtraHostChange} className="contents" /> : null}
      </FloatingToolbar>
    </TooltipProvider>
  )
})
