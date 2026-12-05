import type { FlowEdge, FlowNode } from "../../domain/projectPackages"
import { isPathEdge, sideSpeciesParticipantNodeIds } from "../../domain/reactionGraphRoles"
import { energyTableRows, energyDisplayUnitLabel, relativeEnergyValueFromKcal, type EnergyDisplayOptions } from "../energyDisplay"

export type Phase = EnergyDisplayOptions["energySource"]
export type Unit = EnergyDisplayOptions["outputUnit"]
export type State = { id: string; name: string; node: FlowNode; ts: boolean; group: string; x: number; solution: number; gas: number }
export type Edge = { id: string; from: string; to: string; group: string }
export type Route = { key: string; name: string; series: string; ids: string[]; start: number }
export type Model = ReturnType<typeof buildComparisonModel>

const series = ["blue", "rose", "orange", "ochre", "violet", "aqua", "green"]
const routeLimit = 256

export function buildComparisonModel(nodes: FlowNode[], edges: FlowEdge[], baselineNodeId: string | null) {
  const relative = (energySource: Phase) => {
    const available = new Set(nodes.filter(node => Number.isFinite(energySource === "solution"
      ? node.energyTable?.gsolHartree ?? node.energySolution : node.energyTable?.egasHartree ?? node.energyGas)).map(node => node.id))
    const rows = energyTableRows(nodes, { energySource, baselineNodeId, outputUnit: "kcal/mol" }, edges)
    return new Map(rows.map(row => [row.nodeId, available.has(row.nodeId) && row.relativeExpressionTerms.every(term => available.has(term.nodeId))
      ? row.relative : null]))
  }
  const solution = relative("solution"), gas = relative("gas")
  const participants = sideSpeciesParticipantNodeIds(edges)
  const states: State[] = nodes.filter(node => node.pathRole !== "participant" && !participants.has(node.id)).map(node => ({
    id: node.id, node, name: node.label, ts: node.kind === "transition", group: "shared", x: 0,
    solution: solution.get(node.id) ?? NaN, gas: gas.get(node.id) ?? NaN,
  }))
  const byId = new Map(states.map(state => [state.id, state]))
  const links: Edge[] = edges.filter(edge => isPathEdge(edge) && byId.has(edge.sourceId) && byId.has(edge.targetId))
    .map(edge => ({ id: edge.id, from: edge.sourceId, to: edge.targetId, group: "shared" }))
  const next = new Map(states.map(state => [state.id, new Set<string>()]))
  const incoming = new Set<string>()
  for (const link of links) { next.get(link.from)!.add(link.to); incoming.add(link.to) }

  // Assign branch colours and reaction-coordinate columns independently of which route is active.
  const roots = states.filter(state => !incoming.has(state.id))
  const visited = new Set<string>()
  let color = 0
  for (const root of [...roots, ...states]) {
    if (visited.has(root.id)) continue
    const queue = [root]
    visited.add(root.id)
    for (let i = 0; i < queue.length; i++) {
      const parent = queue[i], children = next.get(parent.id)!
      for (const id of children) {
        if (visited.has(id)) continue
        const child = byId.get(id)!
        child.x = parent.x + 1
        child.group = children.size > 1 ? series[color++ % series.length] : parent.group
        queue.push(child)
        visited.add(id)
      }
    }
  }
  for (const link of links) link.group = byId.get(link.to)!.group

  const routes: Route[] = []
  const covered = new Set<string>()
  let limited = false
  function walk(root: State) {
    const path: string[] = [], onPath = new Set<string>()
    const stack = [{ id: root.id, children: [...next.get(root.id)!], cursor: 0, continued: false }]
    while (stack.length) {
      const frame = stack[stack.length - 1]
      if (!frame.cursor) { path.push(frame.id); onPath.add(frame.id); covered.add(frame.id) }
      const child = frame.children[frame.cursor++]
      if (child !== undefined) {
        if (!onPath.has(child)) {
          frame.continued = true
          stack.push({ id: child, children: [...next.get(child)!], cursor: 0, continued: false })
        }
        continue
      }
      if (!frame.continued) {
        if (routes.length >= routeLimit) { limited = true; return }
        let start = path.length - 1
        while (start > 0 && next.get(path[start - 1])!.size < 2) start--
        const characteristic = path.slice(start).map(id => byId.get(id)!).find(state => state.ts) ?? byId.get(path[start])!
        routes.push({ key: JSON.stringify(path), name: characteristic.name, series: characteristic.group, start, ids: [...path] })
        path.forEach((id, i) => { const state = byId.get(id)!; state.x = Math.max(i, state.x) })
      }
      onPath.delete(frame.id); path.pop(); stack.pop()
    }
  }
  for (const root of [...roots, ...states]) if (!limited && !covered.has(root.id)) walk(root)
  const names = new Map<string, number>()
  for (const route of routes) {
    const occurrence = (names.get(route.name) ?? 0) + 1
    names.set(route.name, occurrence)
    if (occurrence > 1) route.name += ` (${occurrence})`
  }
  return { states, edges: links, routes, byId, limited }
}

export function numberText(value: number, decimals = 1) {
  if (!Number.isFinite(value)) return "—"
  const magnitude = Math.abs(value).toFixed(decimals)
  return value < 0 && Number(magnitude) > 0 ? `−${magnitude}` : magnitude
}

export const convert = relativeEnergyValueFromKcal
export const unitLabel = energyDisplayUnitLabel
export const quantity = (phase: Phase) => phase === "solution" ? "ΔG" : "ΔE"

export function barrierOf(state: State, route: Route, byId: Map<string, State>, phase: Phase) {
  if (!state.ts || !Number.isFinite(state[phase])) return null
  let lowest: State | undefined
  for (const id of route.ids) {
    if (id === state.id) return lowest ? { ref: lowest, value: state[phase] - lowest[phase] } : null
    const prior = byId.get(id)!
    if (!prior.ts && Number.isFinite(prior[phase]) && (!lowest || prior[phase] < lowest[phase])) lowest = prior
  }
  return null
}

export function routeMaxBarrier(route: Route, byId: Map<string, State>, phase: Phase) {
  let best: ReturnType<typeof barrierOf> = null
  for (const id of route.ids) {
    const barrier = barrierOf(byId.get(id)!, route, byId, phase)
    if (barrier && (!best || barrier.value > best.value)) best = barrier
  }
  return best
}

export function clampStart(start: number, size: number, length: number) {
  return Math.max(0, Math.min(start, length - size))
}
export function windowAround(index: number, size: number, length: number) {
  return clampStart(index - Math.ceil((size - 1) / 2), size, length)
}
export function tickStep(span: number, target: number) {
  const raw = span / target, power = 10 ** Math.floor(Math.log10(raw)), n = raw / power
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * power
}
