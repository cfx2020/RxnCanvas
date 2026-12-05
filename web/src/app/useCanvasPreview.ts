import { useCallback, useLayoutEffect, useRef, type RefObject } from "react"
import type { CanvasViewport, FlowBarrier, FlowEdge, FlowNode, Point } from "../domain/projectPackages"
import { isPathEdge } from "../domain/reactionGraphRoles"
import { createBarrierSegment, createFlowEdgeSegment, type BarrierRelativeEnergyLookup } from "./canvasDrawing"
import type { SurfaceSize } from "./canvasGeometry"
import type { EnergyDisplayOptions } from "./energyDisplay"

type NodePreview = {
  node: FlowNode
  nodeMap: Map<string, FlowNode>
  element: HTMLElement | null
  edges: Array<{
    edge: FlowEdge
    midpoint: SVGCircleElement | null
    hitPath: SVGPathElement | null
    visiblePath: SVGPathElement | null
    labelElement: HTMLElement | null
    labelWidth: number
  }>
  barriers: Array<{
    barrier: FlowBarrier
    hitPath: SVGPathElement | null
    guidePath: SVGPathElement | null
    arrowPath: SVGPathElement | null
    labelElement: HTMLElement | null
    labelWidth: number
  }>
}

function inlineElementWidth(element: HTMLElement | null, fallback: number): number {
  if (!element) return fallback
  const styleWidth = Number.parseFloat(element.style.width)
  if (Number.isFinite(styleWidth) && styleWidth > 0) return styleWidth
  return element.offsetWidth > 0 ? element.offsetWidth : fallback
}

function findElementByData<T extends Element>(
  root: ParentNode, selector: string, dataKey: string, value: string,
): T | null {
  return Array.from(root.querySelectorAll<T>(selector)).find((element) => (
    (element as unknown as { dataset: DOMStringMap }).dataset[dataKey] === value
  )) ?? null
}

export function useCanvasPreview({
  canvasRef, canvasWorldRef, viewport, nodeMap, edges, barriers, energyDisplayOptions, relativeEnergyByNodeId,
}: {
  canvasRef: RefObject<HTMLDivElement | null>
  canvasWorldRef: RefObject<HTMLDivElement | null>
  viewport: CanvasViewport
  nodeMap: Map<string, FlowNode>
  edges: FlowEdge[]
  barriers: FlowBarrier[]
  energyDisplayOptions: EnergyDisplayOptions
  relativeEnergyByNodeId: BarrierRelativeEnergyLookup
}) {
  const liveViewportRef = useRef(viewport)
  const livePanActiveRef = useRef(false)
  const nodePreviewRef = useRef<NodePreview | null>(null)

  useLayoutEffect(() => {
    liveViewportRef.current = viewport
  }, [viewport])

  useLayoutEffect(() => {
    const world = canvasWorldRef.current
    if (!world) return
    // Redraw at the committed scale before caching the next gesture.
    world.style.willChange = "auto"
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => world.style.removeProperty("will-change"))
    })
    return () => {
      cancelAnimationFrame(frame)
      world.style.removeProperty("will-change")
    }
  }, [canvasWorldRef, viewport.zoom])

  const getViewport = useCallback(() => liveViewportRef.current, [])

  const setCanvasLivePanActive = useCallback((active: boolean) => {
    if (livePanActiveRef.current === active) return
    livePanActiveRef.current = active
    canvasRef.current?.classList.toggle("is-live-pan", active)
  }, [canvasRef])

  const previewCanvasViewport = useCallback((nextViewport: CanvasViewport) => {
    liveViewportRef.current = nextViewport
    const world = canvasWorldRef.current
    if (!world) return
    setCanvasLivePanActive(true)
    world.style.transform = `translate(${nextViewport.x}px, ${nextViewport.y}px) scale(${nextViewport.zoom})`
  }, [canvasWorldRef, setCanvasLivePanActive])

  const finishCanvasViewportPreview = useCallback(() => {
    setCanvasLivePanActive(false)
  }, [setCanvasLivePanActive])

  const startNodeDragPreview = useCallback((nodeId: string, preferredElement?: HTMLElement | null) => {
    const canvas = canvasRef.current
    const node = nodeMap.get(nodeId)
    if (!canvas || !node) return null
    const element = preferredElement?.dataset.flowNodeId === nodeId
      ? preferredElement
      : findElementByData<HTMLElement>(canvas, "[data-flow-node-id]", "flowNodeId", nodeId)
    const preview: NodePreview = {
      node, nodeMap, element,
      edges: edges.flatMap((edge) => {
        const path = edges.find((item) => item.id === edge.pathEdgeId)
        if (![edge.sourceId, edge.targetId, path?.sourceId, path?.targetId].includes(nodeId)) return []
        if (!nodeMap.has(edge.sourceId) || !nodeMap.has(edge.targetId)) return []
        const edgeElement = findElementByData<SVGGElement>(canvas, "[data-flow-edge-id]", "flowEdgeId", edge.id)
        const labelElement = findElementByData<HTMLElement>(canvas, "[data-flow-edge-label-id]", "flowEdgeLabelId", edge.id)
        return [{
          edge,
          midpoint: findElementByData<SVGCircleElement>(canvas, "[data-flow-midpoint-edge-id]", "flowMidpointEdgeId", edge.id),
          hitPath: edgeElement?.querySelector<SVGPathElement>(".edge-hit-path") ?? null,
          visiblePath: edgeElement?.querySelector<SVGPathElement>(".edge-visible-path") ?? null,
          labelElement,
          labelWidth: inlineElementWidth(labelElement, 80),
        }]
      }),
      barriers: barriers.flatMap((barrier) => {
        if (barrier.sourceId !== nodeId && barrier.targetId !== nodeId) return []
        const barrierElement = findElementByData<SVGGElement>(canvas, "[data-flow-barrier-id]", "flowBarrierId", barrier.id)
        const labelElement = findElementByData<HTMLElement>(canvas, "[data-flow-barrier-label-id]", "flowBarrierLabelId", barrier.id)
        return [{
          barrier,
          hitPath: barrierElement?.querySelector<SVGPathElement>(".barrier-hit-path") ?? null,
          guidePath: barrierElement?.querySelector<SVGPathElement>(".barrier-guide") ?? null,
          arrowPath: barrierElement?.querySelector<SVGPathElement>(".barrier-arrow") ?? null,
          labelElement,
          labelWidth: inlineElementWidth(labelElement, 100),
        }]
      }),
    }
    nodePreviewRef.current = preview
    return preview
  }, [barriers, canvasRef, edges, nodeMap])

  const getNodePreview = useCallback((nodeId: string) => {
    const preview = nodePreviewRef.current
    return preview?.node.id === nodeId && preview.element?.isConnected
      ? preview : startNodeDragPreview(nodeId)
  }, [startNodeDragPreview])

  const previewConnections = useCallback((preview: NodePreview, node: FlowNode) => {
    const previewNodeMap = new Map(preview.nodeMap)
    previewNodeMap.set(node.id, node)
    for (const edgePreview of preview.edges) {
      const segment = createFlowEdgeSegment(edgePreview.edge, previewNodeMap, edges)
      if (!segment) continue
      edgePreview.midpoint?.setAttribute("cx", String(segment.labelPoint.x))
      edgePreview.midpoint?.setAttribute("cy", String(segment.labelPoint.y))
      edgePreview.hitPath?.setAttribute("d", segment.path)
      edgePreview.visiblePath?.setAttribute("d", segment.path)
      if (edgePreview.labelElement) {
        edgePreview.labelElement.style.transform = `translate(${segment.labelPoint.x - edgePreview.labelWidth / 2}px, ${segment.labelPoint.y - (isPathEdge(edgePreview.edge) ? 48 : 16)}px)`
      }
    }
    for (const barrierPreview of preview.barriers) {
      const segment = createBarrierSegment(barrierPreview.barrier, previewNodeMap, energyDisplayOptions, relativeEnergyByNodeId)
      if (!segment) continue
      barrierPreview.hitPath?.setAttribute("d", segment.arrowPath)
      barrierPreview.guidePath?.setAttribute("d", segment.guidePath)
      barrierPreview.arrowPath?.setAttribute("d", segment.arrowPath)
      if (barrierPreview.labelElement) {
        barrierPreview.labelElement.style.transform = `translate(${segment.labelPoint.x - barrierPreview.labelWidth / 2}px, ${segment.labelPoint.y - 20}px)`
      }
    }
  }, [edges, energyDisplayOptions, relativeEnergyByNodeId])

  const previewNodePosition = useCallback((nodeId: string, position: Point) => {
    const preview = getNodePreview(nodeId)
    if (!preview?.element) return
    canvasRef.current?.classList.add("is-live-node-drag")
    preview.element.classList.add("is-live-dragging")
    preview.element.style.transform = `translate(${position.x}px, ${position.y}px)`
    previewConnections(preview, { ...preview.node, position })
  }, [canvasRef, getNodePreview, previewConnections])

  const startNodeResizePreview = useCallback((nodeId: string, element?: HTMLElement | null) => {
    const preview = startNodeDragPreview(nodeId, element)
    if (!preview) return
    canvasRef.current?.classList.add("is-live-node-drag", "is-live-node-resize")
    preview.element?.classList.add("is-live-dragging", "is-live-resizing")
  }, [canvasRef, startNodeDragPreview])

  const previewNodeSize = useCallback((nodeId: string, size: SurfaceSize) => {
    const preview = getNodePreview(nodeId)
    if (!preview?.element) return
    canvasRef.current?.classList.add("is-live-node-drag", "is-live-node-resize")
    preview.element.classList.add("is-live-dragging", "is-live-resizing")
    preview.element.style.width = `${size.width}px`
    preview.element.style.height = `${size.height}px`
    previewConnections(preview, { ...preview.node, size })
  }, [canvasRef, getNodePreview, previewConnections])

  const clearDragPreview = useCallback(() => {
    setCanvasLivePanActive(false)
    canvasRef.current?.classList.remove("is-live-node-drag", "is-live-node-resize")
    nodePreviewRef.current?.element?.classList.remove("is-live-dragging", "is-live-resizing")
    nodePreviewRef.current = null
  }, [canvasRef, setCanvasLivePanActive])

  return {
    getViewport, previewCanvasViewport, finishCanvasViewportPreview,
    startNodeDragPreview, previewNodePosition, startNodeResizePreview, previewNodeSize, clearDragPreview,
  }
}
