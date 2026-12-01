import { Maximize2, ZoomIn, ZoomOut } from "lucide-react"
import { ToolButton } from "@/components/ui/tool-button"
import { TooltipProvider } from "@/components/ui/tooltip"

export function ZoomControls({ zoom, onZoomIn, onZoomOut, onReset }: {
  zoom: number
  onZoomIn: () => void
  onZoomOut: () => void
  onReset: () => void
}) {
  return <TooltipProvider delayDuration={250} disableHoverableContent>
    <div className="zoom-controls" role="group" aria-label="Zoom controls">
      <ToolButton size="tool-sm" label="Reset canvas view" onClick={onReset}><Maximize2 size={16} /></ToolButton>
      <ToolButton size="tool-sm" label="Zoom out" onClick={onZoomOut}><ZoomOut size={16} /></ToolButton>
      <span className="zoom-readout"><span className="sr-only">Zoom level </span>{Math.round(zoom * 100)}%</span>
      <ToolButton size="tool-sm" label="Zoom in" onClick={onZoomIn}><ZoomIn size={16} /></ToolButton>
    </div>
  </TooltipProvider>
}
