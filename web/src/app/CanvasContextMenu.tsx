import {
  CheckSquare,
  ClipboardPaste,
  Copy,
  Crosshair,
  Hash,
  ImagePlus,
  LayoutDashboard,
  Maximize2,
  PencilLine,
  Scan,
  Scissors,
  Trash2,
  Type,
} from "lucide-react"
import { Input } from "@/components/ui/input"
import {
  MenuShortcut,
  PositionedMenu,
  PositionedMenuItem,
  PositionedMenuSeparator,
} from "@/components/ui/dropdown-menu"
import type { CanvasAnnotation, FlowNode } from "../domain/projectPackages"
import { nodeCoefficient } from "./energyDisplay"
import type { CanvasContextMenuRequest } from "./CanvasWorkspace"

function isApplePlatform(): boolean {
  if (typeof window === "undefined") return false
  if (window.rxncanvasDesktop?.platform) return window.rxncanvasDesktop.platform === "darwin"
  return /Mac|iPhone|iPad|iPod/.test(window.navigator.platform)
}

export function CanvasContextMenu({
  request,
  nodeMap,
  annotations,
  hasNodes,
  hasGraphItems,
  onClose,
  onRenameNode,
  onUpdateNodeCoefficient,
  onSetZeroNode,
  onOpenStructure,
  onEditTextAnnotation,
  onCopySelection,
  onCutSelection,
  onPaste,
  onSelectAll,
  onFitView,
  onAutoLayout,
  onInsertTextAtPoint,
  onInsertImageAtPoint,
  onDeleteSelection,
}: {
  request: CanvasContextMenuRequest
  nodeMap: Map<string, FlowNode>
  annotations: CanvasAnnotation[]
  hasNodes: boolean
  hasGraphItems: boolean
  onClose: () => void
  onRenameNode: () => void
  onUpdateNodeCoefficient: (nodeId: string, coefficient: number) => void
  onSetZeroNode: () => void
  onOpenStructure: (nodeId: string) => void
  onEditTextAnnotation: (annotationId: string) => void
  onCopySelection: () => void
  onCutSelection: () => void
  onPaste: () => void
  onSelectAll: () => void
  onFitView: () => void
  onAutoLayout: () => void
  onInsertTextAtPoint: (clientX: number, clientY: number) => void
  onInsertImageAtPoint: () => void
  onDeleteSelection: () => void
}) {
  const { target } = request
  const apple = isApplePlatform()
  const mod = apple ? "⌘" : "Ctrl+"
  const delHint = apple ? "⌫" : "Del"
  const nodeId = target.kind === "node" ? target.nodeId : null
  const node = nodeId ? nodeMap.get(nodeId) ?? null : null
  const annotationId = target.kind === "annotation" ? target.annotationId : null
  const annotation = annotationId ? annotations.find((item) => item.id === annotationId) ?? null : null

  const label = target.kind === "node"
    ? "Node context menu"
    : target.kind === "edge"
      ? "Edge context menu"
      : target.kind === "barrier"
        ? "Barrier context menu"
        : target.kind === "annotation"
          ? "Canvas annotation context menu"
          : "Canvas context menu"

  if (target.kind === "canvas") {
    return (
      <PositionedMenu x={request.x} y={request.y} label={label} onClose={onClose}>
        <PositionedMenuItem aria-keyshortcuts="X" onSelect={() => { onClose(); onInsertTextAtPoint(request.x, request.y) }}>
          <Type size={14} aria-hidden="true" />
          <span>Add text</span>
          <MenuShortcut>X</MenuShortcut>
        </PositionedMenuItem>
        <PositionedMenuItem aria-keyshortcuts="I" onSelect={() => { onClose(); onInsertImageAtPoint() }}>
          <ImagePlus size={14} aria-hidden="true" />
          <span>Insert image…</span>
          <MenuShortcut>I</MenuShortcut>
        </PositionedMenuItem>
        <PositionedMenuItem aria-keyshortcuts="Meta+V Control+V" onSelect={() => { onClose(); onPaste() }}>
          <ClipboardPaste size={14} aria-hidden="true" />
          <span>Paste</span>
          <MenuShortcut>{mod}V</MenuShortcut>
        </PositionedMenuItem>
        <PositionedMenuSeparator />
        <PositionedMenuItem disabled={!hasGraphItems} aria-keyshortcuts="Meta+A Control+A" onSelect={() => { onClose(); onSelectAll() }}>
          <CheckSquare size={14} aria-hidden="true" />
          <span>Select all</span>
          <MenuShortcut>{mod}A</MenuShortcut>
        </PositionedMenuItem>
        <PositionedMenuItem disabled={!hasNodes} aria-keyshortcuts="A" onSelect={() => { onClose(); onAutoLayout() }}>
          <LayoutDashboard size={14} aria-hidden="true" />
          <span>Auto layout</span>
          <MenuShortcut>A</MenuShortcut>
        </PositionedMenuItem>
        <PositionedMenuItem aria-keyshortcuts="F" onSelect={() => { onClose(); onFitView() }}>
          <Scan size={14} aria-hidden="true" />
          <span>Reset canvas view</span>
          <MenuShortcut>F</MenuShortcut>
        </PositionedMenuItem>
      </PositionedMenu>
    )
  }

  const selection = "selection" in target ? target.selection : null
  const canCopyOrCut = Boolean(
    selection && (selection.nodeIds.length > 0 || selection.edgeIds.length > 0 || selection.barrierIds.length > 0),
  )

  return (
    <PositionedMenu x={request.x} y={request.y} label={label} onClose={onClose}>
      {nodeId ? (
        <>
          <PositionedMenuItem onSelect={onRenameNode}>
            <PencilLine size={14} aria-hidden="true" />
            <span>Rename</span>
          </PositionedMenuItem>
          <PositionedMenuItem disabled={node?.pathRole === "participant"} onSelect={onSetZeroNode}>
            <Crosshair size={14} aria-hidden="true" />
            <span>Set zero</span>
          </PositionedMenuItem>
          <PositionedMenuItem onSelect={() => { onClose(); onOpenStructure(nodeId) }}>
            <Maximize2 size={14} aria-hidden="true" />
            <span>Open 3D Structure</span>
          </PositionedMenuItem>
          <label className="flex min-h-8 items-center justify-between gap-2.5 rounded-(--rxn-radius-sm) px-2.5 py-1 text-ui font-medium text-foreground select-none hover:bg-muted focus-within:bg-muted">
            <span className="inline-flex items-center gap-2">
              <Hash size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>Coefficient</span>
            </span>
            <Input
              compact
              type="number"
              inputMode="decimal"
              name="node-coefficient"
              autoComplete="off"
              className="h-6.5 w-16 px-2 text-right font-mono text-ui tabular-nums"
              defaultValue={node ? nodeCoefficient(node) : 1}
              aria-label="Node coefficient"
              onPointerDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                event.stopPropagation()
                if (event.key === "Enter") event.currentTarget.blur()
                if (event.key === "Escape") onClose()
              }}
              onBlur={(event) => {
                const value = Number(event.currentTarget.value)
                if (Number.isFinite(value) && value !== 0) {
                  onUpdateNodeCoefficient(nodeId, Number(value.toFixed(6)))
                }
                onClose()
              }}
            />
          </label>
          <PositionedMenuSeparator />
        </>
      ) : null}

      {annotation?.type === "text" ? (
        <>
          <PositionedMenuItem onSelect={() => { onClose(); onEditTextAnnotation(annotation.id) }}>
            <PencilLine size={14} aria-hidden="true" />
            <span>Edit text</span>
          </PositionedMenuItem>
          <PositionedMenuSeparator />
        </>
      ) : null}

      {canCopyOrCut ? (
        <>
          <PositionedMenuItem aria-keyshortcuts="Meta+C Control+C" onSelect={() => { onClose(); onCopySelection() }}>
            <Copy size={14} aria-hidden="true" />
            <span>Copy</span>
            <MenuShortcut>{mod}C</MenuShortcut>
          </PositionedMenuItem>
          <PositionedMenuItem aria-keyshortcuts="Meta+X Control+X" onSelect={() => { onClose(); onCutSelection() }}>
            <Scissors size={14} aria-hidden="true" />
            <span>Cut</span>
            <MenuShortcut>{mod}X</MenuShortcut>
          </PositionedMenuItem>
          <PositionedMenuSeparator />
        </>
      ) : null}

      <PositionedMenuItem destructive aria-keyshortcuts="Delete Backspace" onSelect={onDeleteSelection}>
        <Trash2 size={14} aria-hidden="true" />
        <span>Delete</span>
        <MenuShortcut className="text-destructive/75">{delHint}</MenuShortcut>
      </PositionedMenuItem>
    </PositionedMenu>
  )
}
