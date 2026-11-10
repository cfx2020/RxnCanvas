import type { FlowEdge, FlowNode, Point } from "../domain/projectPackages"
import { isPathEdge } from "../domain/reactionGraphRoles"
import { createEdgeSegment } from "./canvasDrawing"
import { flowNodeSize } from "./canvasGeometry"
import type { CanvasPointerDraft } from "./canvasDragState"

export const connectionSnapRadiusPx = 44

export type ConnectionMagnetTarget = {
  targetId: string
  point: Point
  distance: number
  side?: "left" | "right"
  pathEdgeId?: string
}

export function connectionTargetAnchor(node: FlowNode): Point {
  const size = flowNodeSize(node)
  return { x: node.position.x, y: node.position.y + size.height * 0.5 }
}

export function nearestConnectionMagnetTarget({
  nodes, edges = [], sourceId, sourcePathEdgeId, current, radius, targetMode = "compatible",
}: {
  nodes: FlowNode[]
  edges?: FlowEdge[]
  sourceId: string
  sourcePathEdgeId?: string
  current: Point
  radius: number
  targetMode?: "compatible" | "middle"
}): ConnectionMagnetTarget | null {
  const candidates: Omit<ConnectionMagnetTarget, "distance">[] = []
  const sourcePath = edges.find((edge) => edge.id === sourcePathEdgeId)
  for (const node of nodes) {
    if (node.id === sourceId || node.id === sourcePath?.targetId) continue
    candidates.push({ targetId: node.id, point: connectionTargetAnchor(node), side: "left" })
    if (targetMode === "middle") {
      const size = flowNodeSize(node)
      candidates.push({ targetId: node.id, point: { x: node.position.x + size.width, y: node.position.y + size.height / 2 }, side: "right" })
    }
  }
  if (!sourcePathEdgeId && targetMode === "compatible") {
    const nodeMap = new Map(nodes.map((node) => [node.id, node]))
    for (const edge of edges) {
      if (!isPathEdge(edge) || edge.sourceId === sourceId || edge.targetId === sourceId) continue
      const source = nodeMap.get(edge.sourceId)
      const target = nodeMap.get(edge.targetId)
      if (!source || !target) continue
      candidates.push({ targetId: edge.targetId, pathEdgeId: edge.id, point: createEdgeSegment(source, target).labelPoint })
    }
  }
  return candidates.map((candidate) => ({ ...candidate, distance: Math.hypot(current.x - candidate.point.x, current.y - candidate.point.y) }))
    .filter((candidate) => candidate.distance <= radius)
    .sort((a, b) => a.distance - b.distance)[0] ?? null
}

export function updateConnectionDraftWithMagnetTarget<TDraft extends CanvasPointerDraft>({
  draft, pointerId, current, nodes, edges = [], radius, targetMode = "compatible",
}: {
  draft: TDraft | null
  pointerId: number
  current: Point
  nodes: FlowNode[]
  edges?: FlowEdge[]
  radius: number
  targetMode?: "compatible" | "middle"
}): TDraft | null {
  if (draft?.pointerId !== pointerId) return draft
  const target = nearestConnectionMagnetTarget({ nodes, edges, sourceId: draft.sourceId, sourcePathEdgeId: draft.pathEdgeId, current, radius, targetMode })
  const { snapTargetId: _id, snapTargetSide: _side, snapPathEdgeId: _path, ...rest } = draft
  return {
    ...rest,
    current: target?.point ?? current,
    ...(target ? { snapTargetId: target.targetId, snapTargetSide: target.side, snapPathEdgeId: target.pathEdgeId } : {}),
  } as TDraft
}
