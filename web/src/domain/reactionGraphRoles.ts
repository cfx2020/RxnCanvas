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
  const references = new Set(reactionPathComponents(nodes, edges).flatMap(component => {
    const reference = component.find(node => node.energyReference)
    return reference ? [reference.id] : []
  }))
  return nodes.map((node) => {
    if (node.energyReference && !references.has(node.id)) {
      const { energyReference: _reference, ...rest } = node
      node = rest
    }
    if (participantIds.has(node.id)) {
      return node.pathRole === "participant" ? node : { ...node, pathRole: "participant" }
    }
    if (node.pathRole !== "participant") return node
    const { pathRole: _pathRole, ...pathNode } = node
    return pathNode
  })
}

// Addition/release species can be shared by independent reaction paths.
export function reactionPathComponents(nodes: FlowNode[], edges: FlowEdge[]): FlowNode[][] {
  const participants = sideSpeciesParticipantNodeIds(edges)
  const pathNodes = nodes.filter(node => !participants.has(node.id))
  const adjacent = new Map(pathNodes.map(node => [node.id, new Set<string>()]))
  for (const edge of edges) {
    if (!isPathEdge(edge) || !adjacent.has(edge.sourceId) || !adjacent.has(edge.targetId)) continue
    adjacent.get(edge.sourceId)!.add(edge.targetId)
    adjacent.get(edge.targetId)!.add(edge.sourceId)
  }
  const componentById = new Map<string, FlowNode[]>()
  const components: FlowNode[][] = []
  for (const node of pathNodes) {
    if (componentById.has(node.id)) continue
    const component: FlowNode[] = []
    components.push(component)
    const queue = [node.id]
    componentById.set(node.id, component)
    for (let index = 0; index < queue.length; index++) {
      for (const id of adjacent.get(queue[index])!) {
        if (componentById.has(id)) continue
        componentById.set(id, component)
        queue.push(id)
      }
    }
  }
  for (const node of pathNodes) componentById.get(node.id)!.push(node)
  return components
}

export function setPathEnergyReference(nodes: FlowNode[], edges: FlowEdge[], nodeId: string): FlowNode[] {
  const component = reactionPathComponents(nodes, edges).find(group => group.some(node => node.id === nodeId))
  if (!component) return nodes
  const ids = new Set(component.map(node => node.id))
  return nodes.map(node => {
    if (!ids.has(node.id)) return node
    if (node.id === nodeId) return node.energyReference ? node : { ...node, energyReference: true }
    if (!node.energyReference) return node
    const { energyReference: _reference, ...rest } = node
    return rest
  })
}
