import type { FlowEdge, FlowNode } from "../domain/projectPackages"
import { isPathEdge, reconcileEdgeDerivedPathRoles, sideSpeciesParticipantNodeId } from "../domain/reactionGraphRoles"

export function attachNodeToStepComposition({ nodes, edges, nodeId, pathEdgeId, role, id }: {
  nodes: FlowNode[]
  edges: FlowEdge[]
  nodeId: string
  pathEdgeId: string
  role: "addition" | "release"
  id: string
}): { nodes: FlowNode[]; edges: FlowEdge[] } | null {
  const path = edges.find((edge) => edge.id === pathEdgeId && isPathEdge(edge))
  if (!path || !nodes.some((node) => node.id === nodeId)) return null
  if (edges.some((edge) => isPathEdge(edge) && (edge.sourceId === nodeId || edge.targetId === nodeId))) return null
  const existing = edges.find((edge) => edge.pathEdgeId === pathEdgeId && sideSpeciesParticipantNodeId(edge) === nodeId)
  if (existing?.stepRole === role) return null
  const sideEdge: FlowEdge = {
    id, label: "path", stepRole: role, pathEdgeId,
    sourceId: role === "addition" ? nodeId : path.sourceId,
    targetId: role === "addition" ? path.targetId : nodeId,
  }
  const nextEdges = [...edges.filter((edge) => edge !== existing), sideEdge]
  return { nodes: reconcileEdgeDerivedPathRoles(nodes, nextEdges), edges: nextEdges }
}
