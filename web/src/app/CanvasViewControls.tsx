import { GitCompareArrows, Table2, Workflow } from "lucide-react"
import { ToolButton } from "@/components/ui/tool-button"
import { TooltipProvider } from "@/components/ui/tooltip"
import type { WorkbenchViewMode } from "./projectWorkspace"

const views = [
  { mode: "canvas", label: "Canvas view", icon: Workflow },
  { mode: "table", label: "Table view", icon: Table2 },
  { mode: "comparison", label: "Path comparison", icon: GitCompareArrows },
] as const

export function CanvasViewControls({ mode, onChange, side = "bottom" }: {
  mode: WorkbenchViewMode
  onChange: (mode: WorkbenchViewMode) => void
  side?: "bottom" | "left" | "right"
}) {
  const vertical = side !== "bottom"
  return <TooltipProvider delayDuration={250} disableHoverableContent>
    <div
      role="group"
      aria-label="Canvas views"
      data-slot="canvas-view-controls"
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-tool border border-solid border-border/70 bg-muted/75 p-0.5 ${vertical ? "flex-col" : "h-control"}`}
    >
      {views.map(({ mode: value, label, icon: Icon }) => (
        <ToolButton
          key={value}
          variant="segment"
          size="segment-icon"
          label={label}
          side={side}
          aria-pressed={mode === value}
          aria-keyshortcuts={value === "table" ? "T" : undefined}
          onClick={() => onChange(value)}
        >
          <Icon size={16} />
        </ToolButton>
      ))}
    </div>
  </TooltipProvider>
}
