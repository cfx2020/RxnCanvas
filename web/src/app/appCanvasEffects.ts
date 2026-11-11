import type { CanvasViewport, FlowEdge, FlowNode, Point } from "../domain/projectPackages"
import {
  connectionSnapRadiusPx,
  updateConnectionDraftWithMagnetTarget,
} from "./canvasConnectionMagnetism"
import { viewportFromCanvasWheel } from "./canvasGeometry"
import { updateDraftCurrentForPointer, type CanvasPointerDraft } from "./canvasEditState"
import type { Setter } from "./appStateAppliers"

export type ScreenToWorld = (point: Point) => Point

export function subscribeCanvasWheel({
  canvas,
  setViewport,
  getViewport,
  previewViewport,
  finishPreview,
}: {
  canvas: HTMLDivElement | null
  setViewport: Setter<CanvasViewport>
  getViewport?: () => CanvasViewport
  previewViewport?: (viewport: CanvasViewport) => void
  finishPreview?: () => void
}): () => void {
  if (!canvas) return () => undefined

  let pendingWheel: {
    delta: Point
    clientPoint: Point
    canvasOffset: Point
    zoomGesture: boolean
  } | null = null
  let wheelFrame: number | null = null
  let commitTimer: number | null = null
  let liveViewport: CanvasViewport | null = null

  const clearCommitTimer = () => {
    if (commitTimer === null) return
    window.clearTimeout(commitTimer)
    commitTimer = null
  }

  const commitLiveViewport = () => {
    clearCommitTimer()
    const committedViewport = liveViewport
    if (!committedViewport) return
    liveViewport = null
    setViewport(() => committedViewport)
    finishPreview?.()
  }

  const scheduleCommit = () => {
    clearCommitTimer()
    commitTimer = window.setTimeout(commitLiveViewport, 70)
  }

  const applyPendingWheel = () => {
    wheelFrame = null
    const wheel = pendingWheel
    pendingWheel = null
    if (!wheel) return

    if (previewViewport && getViewport) {
      const nextViewport = viewportFromCanvasWheel(
        liveViewport ?? getViewport(),
        wheel.canvasOffset,
        wheel.clientPoint,
        wheel.delta,
        wheel.zoomGesture,
      )
      liveViewport = nextViewport
      previewViewport(nextViewport)
      scheduleCommit()
      return
    }

    setViewport((current) => viewportFromCanvasWheel(
      current,
      wheel.canvasOffset,
      wheel.clientPoint,
      wheel.delta,
      wheel.zoomGesture,
    ))
  }

  const queueWheel = (wheel: NonNullable<typeof pendingWheel>) => {
    if (pendingWheel && pendingWheel.zoomGesture === wheel.zoomGesture) {
      pendingWheel = {
        ...wheel,
        delta: {
          x: pendingWheel.delta.x + wheel.delta.x,
          y: pendingWheel.delta.y + wheel.delta.y,
        },
      }
    } else {
      if (pendingWheel) applyPendingWheel()
      pendingWheel = wheel
    }
    if (wheelFrame !== null) return
    wheelFrame = window.requestAnimationFrame(applyPendingWheel)
  }

  const handleCanvasWheel = (event: WheelEvent) => {
    event.preventDefault()
    const zoomGesture = event.ctrlKey || event.metaKey
    const rect = zoomGesture ? canvas.getBoundingClientRect() : null
    queueWheel({
      canvasOffset: { x: rect?.left ?? 0, y: rect?.top ?? 0 },
      clientPoint: { x: event.clientX, y: event.clientY },
      delta: { x: event.deltaX, y: event.deltaY },
      zoomGesture,
    })
  }

  const dispose = () => {
    canvas.removeEventListener("wheel", handleCanvasWheel)
    if (wheelFrame !== null) window.cancelAnimationFrame(wheelFrame)
    wheelFrame = null
    if (pendingWheel) {
      const wheel = pendingWheel
      pendingWheel = null
      if (previewViewport && getViewport) {
        liveViewport = viewportFromCanvasWheel(
          liveViewport ?? getViewport(),
          wheel.canvasOffset,
          wheel.clientPoint,
          wheel.delta,
          wheel.zoomGesture,
        )
      } else {
        setViewport((current) => viewportFromCanvasWheel(
          current,
          wheel.canvasOffset,
          wheel.clientPoint,
          wheel.delta,
          wheel.zoomGesture,
        ))
      }
    }
    commitLiveViewport()
  }

  canvas.addEventListener("wheel", handleCanvasWheel, { passive: false })
  return dispose
}

export function subscribeConnectionDraftPointer({
  draft,
  nodes = [],
  edges = [],
  snapRadiusWorld = connectionSnapRadiusPx,
  screenToWorld,
  setConnectionDraft,
  finishConnectionDraftAtClientPoint,
}: {
  draft: CanvasPointerDraft | null
  nodes?: FlowNode[]
  edges?: FlowEdge[]
  snapRadiusWorld?: number
  screenToWorld: ScreenToWorld
  setConnectionDraft: Setter<CanvasPointerDraft | null>
  finishConnectionDraftAtClientPoint: (pointerId: number, clientX: number, clientY: number) => boolean
}): () => void {
  if (!draft) return () => undefined
  let pendingPointerMove: globalThis.PointerEvent | null = null
  let pointerMoveFrame: number | null = null

  const applyPendingPointerMove = () => {
    pointerMoveFrame = null
    const event = pendingPointerMove
    pendingPointerMove = null
    if (!event || event.pointerId !== draft.pointerId) return
    const current = screenToWorld({ x: event.clientX, y: event.clientY })
    setConnectionDraft((currentDraft) => (
      nodes.length > 0
        ? updateConnectionDraftWithMagnetTarget({
          draft: currentDraft,
          pointerId: event.pointerId,
          current,
          nodes,
          edges,
          radius: snapRadiusWorld,
        })
        : updateDraftCurrentForPointer(currentDraft, event.pointerId, current)
    ))
  }

  const handleWindowPointerMove = (event: globalThis.PointerEvent) => {
    if (event.pointerId !== draft.pointerId) return
    pendingPointerMove = event
    if (pointerMoveFrame !== null) return
    pointerMoveFrame = window.requestAnimationFrame(applyPendingPointerMove)
  }
  const handleWindowPointerEnd = (event: globalThis.PointerEvent) => {
    if (event.pointerId !== draft.pointerId) return
    if (pointerMoveFrame !== null) window.cancelAnimationFrame(pointerMoveFrame)
    pointerMoveFrame = null
    pendingPointerMove = null
    if (event.type === "pointercancel") setConnectionDraft(null)
    else finishConnectionDraftAtClientPoint(event.pointerId, event.clientX, event.clientY)
  }

  window.addEventListener("pointermove", handleWindowPointerMove)
  window.addEventListener("pointerup", handleWindowPointerEnd)
  window.addEventListener("pointercancel", handleWindowPointerEnd)
  return () => {
    window.removeEventListener("pointermove", handleWindowPointerMove)
    window.removeEventListener("pointerup", handleWindowPointerEnd)
    window.removeEventListener("pointercancel", handleWindowPointerEnd)
    if (pointerMoveFrame !== null) window.cancelAnimationFrame(pointerMoveFrame)
    pointerMoveFrame = null
    pendingPointerMove = null
  }
}
