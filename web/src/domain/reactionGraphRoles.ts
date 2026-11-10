import type { FlowEdge, FlowNode } from "./projectPackages"

export function isPathEdge(edge: FlowEdge): boolean {
  return edge.stepRole !== "addition" && edge.stepRole !== "release"
}

export function pruneDanglingStepEdges(edges: FlowEdge[]): FlowEdge[] {
  const paths = new Map(edges.filter(isPathEdge).map((edge) => [edge.id, edge]))
  return edges.filter((edge) => {
    if (isPathEdge(edge)) return true
    const path = edge.pathEdgeId ? paths.get(edge.pathEdgeId) : null
    const participantId = sideSpeciesParticipantNodeId(edge)
    return Boolean(path && participantId !== path.sourceId && participantId !== path.targetId
      && (edge.stepRole === "addition" ? edge.targetId === path.targetId : edge.sourceId === path.sourceId))
  })
}

export function sideSpeciesParticipantNodeId(edge: FlowEdge): string | null {
  if (edge.stepRole === "addition") return edge.sourceId
  if (edge.stepRole === "release") return edge.targetId
  return null
}

export function sideSpeciesParticipantNodeIds(edges: FlowEdge[]): Set<string> {
  const participantIds = new Set<string>()
  for (const edge of edges) {
    const participantId = sideSpeciesParticipantNodeId(edge)
    if (participantId) participantIds.add(participantId)
  }
  return participantIds
}

export function reconcileEdgeDerivedPathRoles(nodes: FlowNode[], edges: FlowEdge[]): FlowNode[] {
  const participantIds = sideSpeciesParticipantNodeIds(edges)
  return nodes.map((node) => {
    if (participantIds.has(node.id)) {
      return node.pathRole === "participant" ? node : { ...node, pathRole: "participant" }
    }
    if (node.pathRole !== "participant") return node
    const { pathRole: _pathRole, ...pathNode } = node
    return pathNode
  })
}
