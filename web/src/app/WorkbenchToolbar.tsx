import { Fragment, memo, type CSSProperties, type PointerEvent as ReactPointerEvent, type Ref } from "react"
import { ToolButton } from "@/components/ui/tool-button"
import { PillSelect } from "@/components/ui/input"
import { Tooltip, TooltipProvider } from "@/components/ui/tooltip"
import {
  GripVertical,
  Hand,
  ImagePlus,
  LayoutDashboard,
  Maximize2,
  MousePointer2,
  Redo2,
  Table2,
  Type,
  Undo2,
  type LucideIcon,
} from "lucide-react"
import type { EnergyDisplayOptions } from "./energyDisplay"
import type { ToolbarPlacement } from "./toolbarPlacement"

type ViewMode = "canvas" | "table"
type ToolbarCommand = { label: string; shortcut: string; icon: LucideIcon; pressed?: boolean; disabled?: boolean; run: () => void }
type CanvasTool = "select" | "pan" | "text"

export const WorkbenchToolbar = memo(function WorkbenchToolbar({
  tool,
  viewMode,
  onSetTool,
  onSetViewMode,
  energyDisplayOptions,
  onEnergyDisplayOptionsChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onAutoLayout,
  onFitView,
  onInsertImage,
  placement,
  onDragStart,
  toolbarRef,
  style,
}: {
  tool: CanvasTool
  viewMode: ViewMode
  onSetTool: (tool: CanvasTool) => void
  onSetViewMode: (mode: ViewMode) => void
  energyDisplayOptions: EnergyDisplayOptions
  onEnergyDisplayOptionsChange: (options: EnergyDisplayOptions) => void
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  onAutoLayout: () => void
  onFitView: () => void
  onInsertImage: () => void
  placement: ToolbarPlacement
  onDragStart: (event: ReactPointerEvent<HTMLButtonElement>) => void
  toolbarRef?: Ref<HTMLDivElement>
  style?: CSSProperties
}) {
  const layout = placement.mode === "floating" ? "horizontal" : "vertical"
  const docked = placement.mode !== "floating"
  const side = placement.mode === "left" ? "right" : placement.mode === "right" ? "left" : "bottom"
  const moveLabel = docked ? "Drag toolbar away from edge" : "Move toolbar"
  const tableHint = viewMode === "table" ? "Close energy table" : "Open energy table"
  const commandGroups: ToolbarCommand[][] = [[
    { label: "Select tool", shortcut: "V", icon: MousePointer2, pressed: tool === "select", run: () => onSetTool("select") },
    { label: "Pan tool", shortcut: "H", icon: Hand, pressed: tool === "pan", run: () => onSetTool("pan") },
    { label: "Text tool", shortcut: "X", icon: Type, pressed: tool === "text", run: () => onSetTool("text") },
    { label: "Insert image", shortcut: "I", icon: ImagePlus, run: onInsertImage },
  ], [
    { label: "Undo canvas edit", shortcut: "Meta+Z Control+Z", icon: Undo2, disabled: !canUndo, run: onUndo },
    { label: "Redo canvas edit", shortcut: "Meta+Shift+Z Control+Y", icon: Redo2, disabled: !canRedo, run: onRedo },
    { label: "Auto layout", shortcut: "A", icon: LayoutDashboard, run: onAutoLayout },
    { label: "Fit view", shortcut: "F", icon: Maximize2, run: onFitView },
  ]]

  return (
    <TooltipProvider delayDuration={250} disableHoverableContent>
      <div
        ref={toolbarRef}
        className={`floating-toolbar layout-${layout}${docked ? ` is-docked dock-${placement.mode}` : ""}`}
        data-layout={layout}
        data-placement={placement.mode}
        style={style}
        role="toolbar"
        aria-label="Canvas commands"
      >
        <ToolButton side={side} label={moveLabel} variant="ghost" className="toolbar-drag-handle size-7.5 min-w-0 rounded-tool bg-(--rxn-surface-solid) text-(--rxn-ink-faint) enabled:hover:bg-(--rxn-surface-solid) enabled:hover:text-foreground" onPointerDown={onDragStart}><GripVertical size={16} /></ToolButton>
        <div className="toolbar-energy-chip" role="group" aria-label="Energy and view">
          <label>
            <span className="visually-hidden">Energy</span>
            <Tooltip side={side} label={energyDisplayOptions.energySource === "gas" ? "Gas-phase electronic energy" : "Solution free energy"}><PillSelect
              aria-label="Energy"
              value={energyDisplayOptions.energySource}
              onChange={(event) => onEnergyDisplayOptionsChange({
                ...energyDisplayOptions,
                energySource: event.currentTarget.value as EnergyDisplayOptions["energySource"],
              })}
            >
              <option value="gas">ΔEgas</option>
              <option value="solution">ΔGsol</option>
            </PillSelect></Tooltip>
          </label>
        </div>
        <div className="toolbar-divider" />
        <ToolButton label="Table view" hint={tableHint} side={side}
          aria-pressed={viewMode === "table"}
          aria-keyshortcuts="T"
          onClick={() => onSetViewMode(viewMode === "table" ? "canvas" : "table")}
        >
          <Table2 size={18} />
        </ToolButton>
        {commandGroups.map((group, index) => <Fragment key={index}>
          <div className="toolbar-divider" />
          {group.map(({ label, shortcut, icon: Icon, pressed, disabled, run }) =>
            <ToolButton key={label} label={label} side={side} aria-keyshortcuts={shortcut} aria-pressed={pressed} disabled={disabled} onClick={run}><Icon size={18} /></ToolButton>)}
        </Fragment>)}
      </div>
    </TooltipProvider>
  )
})
