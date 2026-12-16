import { formatCoefficientValue, sortedEnergyTableRows, visibleEnergyTableRows, type EnergyDisplayOptions, type EnergyTableRow } from "../app/energyDisplay"
import { buildPngReport } from "./reportPng"
import { buildXlsxWorkbook } from "./reportWorkbook"
import type { FlowEdge, FlowNode, NodeKind } from "./projectPackages"
import { chemDrawBondLength, chemDrawCaptionLimit, composeChemDrawEnergyDiagramCdxml, type ChemDrawCdxmlExchange } from "./chemdrawCdxmlComposer"

export { buildReportSvg } from "./reportPng"
export { buildXlsxWorkbook } from "./reportWorkbook"

export type ReportExportFormat = "png" | "cdxml" | "xlsx"

export type ReportExportOptions = {
  formats: ReportExportFormat[]
  basename: string
  title: string
}

export type ReportExportContext = {
  projectLabel: string
  basename: string
  title: string
  nodes: FlowNode[]
  edges: FlowEdge[]
  rows: EnergyTableRow[]
  energyDisplayOptions?: EnergyDisplayOptions
}

export type ReportExportArtifact = {
  id: string
  format: ReportExportFormat
  fileName: string
  mimeType: string
  byteLength: number
  data: string | Uint8Array
}

type ReportExportCapability = {
  format: ReportExportFormat
  extension: string
  mimeType: string
  label: string
}

const imageWidth = 960
const imageHeight = 620
const cdxmlProfileHeight = 240
const encoder = new TextEncoder()

export const defaultReportExportOptions: ReportExportOptions = {
  formats: ["png", "cdxml", "xlsx"],
  basename: "rxncanvas-report",
  title: "Reaction path report",
}

export const reportExportCapabilities: readonly ReportExportCapability[] = [
  { format: "png", extension: "png", mimeType: "image/png", label: "PNG" },
  { format: "cdxml", extension: "cdxml", mimeType: "chemical/x-cdxml", label: "CDXML" },
  {
    format: "xlsx",
    extension: "xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    label: "XLSX",
  },
]

export function reportExportFormats(): ReportExportFormat[] {
  return reportExportCapabilities.map((capability) => capability.format)
}

export function reportExportCapability(format: ReportExportFormat): ReportExportCapability {
  return reportExportCapabilities.find((capability) => capability.format === format) ?? reportExportCapabilities[0]
}

export async function createReportArtifact(
  format: ReportExportFormat,
  context: ReportExportContext,
): Promise<ReportExportArtifact> {
  const capability = reportExportCapability(format)
  const fileName = `${safeBasename(context.basename || context.projectLabel)}.${capability.extension}`
  const data = format === "cdxml" ? buildCdxmlReport(context)
    : format === "xlsx" ? buildXlsxWorkbook(context)
    : await buildPngReport(context)
  return {
    id: `${format}-${Date.now()}`,
    format,
    fileName,
    mimeType: capability.mimeType,
    byteLength: typeof data === "string" ? encoder.encode(data).byteLength : data.byteLength,
    data,
  }
}

export function buildCdxmlReport(context: ReportExportContext): string {
  const diagram = buildEnergyDiagramModel(context)
  const upperLevels = layoutCdxmlLevels(diagram)
  const levelById = new Map(diagram.levels.map(level => [level.nodeId, level]))
  const paths = new Map(context.edges.filter(edge => edge.stepRole !== "addition" && edge.stepRole !== "release").map(edge => [edge.id, edge]))
  const participants = new Map(context.nodes.filter(node => node.pathRole === "participant").map(node => [node.id, node]))
  const exchanges = new Map<string, ChemDrawCdxmlExchange>()
  const drawnParticipants = new Set<string>()
  const structures: Array<{ label: string; kind: NodeKind; x: number; above: boolean; cdxml?: string }> = diagram.levels.flatMap(level => level.node?.manualStructureCdxml ? [{
    label: level.label,
    kind: level.kind,
    x: level.x,
    above: upperLevels.has(level.nodeId),
    cdxml: level.node.manualStructureCdxml,
  }] : [])
  for (const edge of context.edges) {
    if (edge.stepRole !== "addition" && edge.stepRole !== "release") continue
    const participant = participants.get(edge.sourceId) ?? participants.get(edge.targetId)
    const path = paths.get(edge.pathEdgeId ?? "")
    if (!participant || !path) continue
    const source = levelById.get(path.sourceId)
    const target = levelById.get(path.targetId)
    if (!source || !target) continue
    const exchange = exchanges.get(path.id) ?? { source, target, additions: [], releases: [] }
    const label = participant.label || participant.formula || "species"
    const coefficient = formatCoefficientValue(participant.coefficient ?? 1)
    const term = coefficient === "1" ? label : `${coefficient} ${label}`
    const terms = edge.stepRole === "addition" ? exchange.additions : exchange.releases
    terms.push(term)
    exchanges.set(path.id, exchange)
    if (levelById.has(participant.id) || drawnParticipants.has(participant.id)) continue
    structures.push({
      label,
      kind: participant.kind,
      x: (source.x + target.x) / 2,
      above: edge.stepRole === "addition",
      cdxml: participant.manualStructureCdxml,
    })
    drawnParticipants.add(participant.id)
  }
  return composeChemDrawEnergyDiagramCdxml({
    title: context.title || context.projectLabel,
    levels: diagram.levels.map((level) => ({
      label: level.label,
      relative: level.relative,
      x: level.x,
      y: level.y,
    })),
    links: diagram.links,
    structures,
    exchanges: [...exchanges.values()],
  })
}

type EnergyDiagramLevel = {
  nodeId: string
  label: string
  kind: NodeKind
  node?: FlowNode
  relative: number | null
  x: number
  y: number
  depth: number
  lane: number
}

function layoutCdxmlLevels(diagram: EnergyDiagramModel): Set<string> {
  const columns = new Map<number, EnergyDiagramLevel[]>()
  for (const level of diagram.levels) {
    const column = columns.get(level.depth) ?? []
    column.push(level)
    columns.set(level.depth, column)
  }
  const profileHeight = Math.max(cdxmlProfileHeight, Math.min(400, columns.size * 24))
  const yScale = profileHeight / (diagram.plot.bottom - diagram.plot.top)
  for (const level of diagram.levels) {
    level.y = diagram.plot.top + (level.y - diagram.plot.top) * yScale
  }

  const captionSpacing = (level: EnergyDiagramLevel) => Math.min(level.label.length, chemDrawCaptionLimit) * 5.5 + 4
  const defaultStep = Math.min(70, Math.max(60, ...diagram.levels.map(captionSpacing)))
  // Keep branch slots stable when the profile uses a taller energy scale.
  const slotClearance = 52 * profileHeight / cdxmlProfileHeight
  const assignments = new Map<EnergyDiagramLevel, number>()
  const slotCenters = new Map<number, number[]>()
  let columnX = 0
  for (const [, levels] of [...columns].sort(([a], [b]) => a - b)) {
    levels.sort((left, right) => left.lane - right.lane)
    const slotStep = Math.max(defaultStep, ...levels.map(captionSpacing))
    const slots: EnergyDiagramLevel[][] = []
    levels.forEach(level => {
      const slotIndex = slots.findIndex(slot => slot.every(other => Math.abs(level.y - other.y) >= slotClearance))
      if (slotIndex >= 0) {
        slots[slotIndex].push(level)
      } else {
        slots.push([level])
      }
      assignments.set(level, slotIndex >= 0 ? slotIndex : slots.length - 1)
    })
    slotCenters.set(levels[0].depth, slots.map((_, index) => columnX + index * slotStep + slotStep / 2))
    columnX += slots.length * slotStep
  }
  positionCdxmlLevels(columns, assignments, slotCenters)
  minimizeCdxmlConnectorCrossings(diagram, columns, assignments, slotCenters)

  const upperLevels = new Set<string>()
  const middleY = diagram.plot.top + profileHeight / 2
  for (const levels of columns.values()) {
    levels.sort((left, right) => left.y - right.y
      || (left.node?.position.y ?? 0) - (right.node?.position.y ?? 0))
    levels.forEach((level, index) => {
      if (levels.length > 1 ? index < Math.ceil(levels.length / 2) : level.kind === "transition" || level.y < middleY) {
        upperLevels.add(level.nodeId)
      }
    })
  }
  return upperLevels
}

function positionCdxmlLevels(
  columns: Map<number, EnergyDiagramLevel[]>,
  assignments: Map<EnergyDiagramLevel, number>,
  slotCenters: Map<number, number[]>,
): void {
  for (const [depth, levels] of columns) {
    const centers = slotCenters.get(depth) ?? []
    for (const level of levels) {
      level.x = centers[assignments.get(level) ?? 0] ?? 0
    }
  }
}

function minimizeCdxmlConnectorCrossings(
  diagram: EnergyDiagramModel,
  columns: Map<number, EnergyDiagramLevel[]>,
  assignments: Map<EnergyDiagramLevel, number>,
  slotCenters: Map<number, number[]>,
): void {
  let currentCrossings = cdxmlConnectorCrossingCount(diagram.links)
  while (currentCrossings > 0) {
    const swaps: Array<{ depth: number; levels: EnergyDiagramLevel[]; leftSlot: number; rightSlot: number }> = []
    for (const levels of columns.values()) {
      const slots = slotCenters.get(levels[0]?.depth ?? -1) ?? []
      for (let leftSlot = 0; leftSlot < slots.length; leftSlot += 1) {
        for (let rightSlot = leftSlot + 1; rightSlot < slots.length; rightSlot += 1) {
          const swappedLevels = levels.filter(level => assignments.get(level) === leftSlot || assignments.get(level) === rightSlot)
          if (!swappedLevels.some(level => assignments.get(level) === leftSlot)
            || !swappedLevels.some(level => assignments.get(level) === rightSlot)) continue
          swaps.push({ depth: levels[0].depth, levels: swappedLevels, leftSlot, rightSlot })
        }
      }
    }
    const best: { swaps: typeof swaps | null; crossings: number } = { swaps: null, crossings: currentCrossings }
    const evaluate = (candidates: typeof swaps) => {
      candidates.forEach(candidate => swapCdxmlSlots(candidate.levels, assignments, candidate.leftSlot, candidate.rightSlot))
      positionCdxmlLevels(columns, assignments, slotCenters)
      const crossings = cdxmlConnectorCrossingCount(diagram.links)
      candidates.forEach(candidate => swapCdxmlSlots(candidate.levels, assignments, candidate.leftSlot, candidate.rightSlot))
      positionCdxmlLevels(columns, assignments, slotCenters)
      if (crossings < best.crossings) {
        best.swaps = candidates
        best.crossings = crossings
      }
    }
    swaps.forEach(swap => evaluate([swap]))
    for (let left = 0; left < swaps.length; left += 1) {
      for (let right = left + 1; right < swaps.length; right += 1) {
        if (swaps[left].depth !== swaps[right].depth) evaluate([swaps[left], swaps[right]])
      }
    }
    if (!best.swaps) return
    best.swaps.forEach(swap => swapCdxmlSlots(swap.levels, assignments, swap.leftSlot, swap.rightSlot))
    positionCdxmlLevels(columns, assignments, slotCenters)
    currentCrossings = best.crossings
  }
}

function swapCdxmlSlots(
  levels: EnergyDiagramLevel[],
  assignments: Map<EnergyDiagramLevel, number>,
  leftSlot: number,
  rightSlot: number,
): void {
  for (const level of levels) {
    if (assignments.get(level) === leftSlot) assignments.set(level, rightSlot)
    else if (assignments.get(level) === rightSlot) assignments.set(level, leftSlot)
  }
}

function cdxmlConnectorCrossingCount(links: EnergyDiagramLink[]): number {
  const segments = links.map(({ source, target }) => {
    const direction = source.x <= target.x ? 1 : -1
    return {
      start: { x: source.x + direction * chemDrawBondLength / 2, y: source.y },
      end: { x: target.x - direction * chemDrawBondLength / 2, y: target.y },
    }
  })
  let crossings = 0
  for (let left = 0; left < segments.length; left += 1) {
    for (let right = left + 1; right < segments.length; right += 1) {
      if (lineSegmentsCross(segments[left], segments[right])) crossings += 1
    }
  }
  return crossings
}

function lineSegmentsCross(
  left: { start: { x: number; y: number }; end: { x: number; y: number } },
  right: { start: { x: number; y: number }; end: { x: number; y: number } },
): boolean {
  const side = (segment: typeof left, point: typeof left.start) => (
    (segment.end.x - segment.start.x) * (point.y - segment.start.y)
    - (segment.end.y - segment.start.y) * (point.x - segment.start.x)
  )
  return side(left, right.start) * side(left, right.end) < -0.01
    && side(right, left.start) * side(right, left.end) < -0.01
}

type EnergyDiagramLink = {
  source: EnergyDiagramLevel
  target: EnergyDiagramLevel
}

type EnergyDiagramModel = {
  plot: {
    left: number
    right: number
    top: number
    bottom: number
  }
  levels: EnergyDiagramLevel[]
  links: EnergyDiagramLink[]
}

export function buildEnergyDiagramModel(context: ReportExportContext): EnergyDiagramModel {
  const sorted = sortedEnergyTableRows(context.rows, context.nodes, context.edges)
  const rows = visibleEnergyTableRows(sorted, "relative")
  const levelsSource = rows.length > 0 ? rows : sorted
  const layout = graphDepthLayout(context, levelsSource)
  const xStep = 118
  const widestColumn = Math.max(...Array.from(layout.columnSizeByDepth.values()), 1)
  const sideMargin = 86
  const width = Math.max(
    imageWidth,
    (layout.maxDepth + 1) * xStep + sideMargin * 2 + Math.max(0, widestColumn - 1) * 42,
  )
  const height = imageHeight
  const plot = { left: sideMargin, right: width - sideMargin, top: 126, bottom: height - 252 }
  const finiteValues = levelsSource
    .map((row) => row.relative)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value))
  const minValue = finiteValues.length > 0 ? Math.min(...finiteValues) : 0
  const maxValue = finiteValues.length > 0 ? Math.max(...finiteValues) : 0
  const energyRange = maxValue - minValue
  const padding = energyRange > 0 ? energyRange * 0.12 : 1
  const yMin = minValue - padding
  const yMax = maxValue + padding
  const ySpan = Math.max(yMax - yMin, 1)
  const nodeById = new Map(context.nodes.map((node) => [node.id, node]))
  const levels: EnergyDiagramLevel[] = levelsSource.map((row) => {
    const depth = layout.depthByNodeId.get(row.nodeId) ?? 0
    const lane = layout.laneByNodeId.get(row.nodeId) ?? 0
    const columnSize = layout.columnSizeByDepth.get(depth) ?? 1
    const baseX = layout.maxDepth === 0
      ? width / 2
      : plot.left + depth * ((plot.right - plot.left) / Math.max(layout.maxDepth, 1))
    const branchLaneOffset = Math.min(46, xStep / Math.max(columnSize, 2))
    const laneOffset = columnSize > 1 ? (lane - (columnSize - 1) / 2) * branchLaneOffset : 0
    const x = baseX + laneOffset
    const relative = typeof row.relative === "number" && Number.isFinite(row.relative) ? row.relative : null
    const y = relative == null
      ? plot.top + (plot.bottom - plot.top) / 2
      : plot.bottom - ((relative - yMin) / ySpan) * (plot.bottom - plot.top)
    return {
      nodeId: row.nodeId,
      label: row.label,
      kind: row.kind,
      node: nodeById.get(row.nodeId),
      relative,
      x,
      y,
      depth,
      lane,
    }
  })
  const levelByNodeId = new Map(levels.map((level) => [level.nodeId, level]))
  const graphLinks = context.edges.flatMap((edge): EnergyDiagramLink[] => {
    if (edge.stepRole === "addition" || edge.stepRole === "release") return []
    const source = levelByNodeId.get(edge.sourceId)
    const target = levelByNodeId.get(edge.targetId)
    if (!source || !target) return []
    return [{ source, target }]
  })
  const links = graphLinks.length > 0
    ? graphLinks
    : levels.slice(0, -1).map((source, index) => ({ source, target: levels[index + 1] }))
  return { plot, levels, links }
}

type DiagramGraphLayout = {
  depthByNodeId: Map<string, number>
  laneByNodeId: Map<string, number>
  columnSizeByDepth: Map<number, number>
  maxDepth: number
}

function graphDepthLayout(context: ReportExportContext, rows: EnergyTableRow[]): DiagramGraphLayout {
  const rowIds = new Set(rows.map((row) => row.nodeId))
  const sortedIds = rows.map((row) => row.nodeId)
  const sortedIndex = new Map(sortedIds.map((nodeId, index) => [nodeId, index]))
  const nodeById = new Map(context.nodes.map((node) => [node.id, node]))
  const pathEdges = context.edges.filter((edge) => (
    edge.stepRole !== "addition"
    && edge.stepRole !== "release"
    && rowIds.has(edge.sourceId)
    && rowIds.has(edge.targetId)
  ))
  const orderByPosition = (leftId: string, rightId: string) => {
    const leftX = nodeById.get(leftId)?.position.x ?? sortedIndex.get(leftId) ?? 0
    const rightX = nodeById.get(rightId)?.position.x ?? sortedIndex.get(rightId) ?? 0
    return leftX - rightX || (sortedIndex.get(leftId) ?? 0) - (sortedIndex.get(rightId) ?? 0)
  }
  const forwardEdges = pathEdges.filter((edge) => orderByPosition(edge.sourceId, edge.targetId) < 0)
  const orderedIds = [...sortedIds].sort(orderByPosition)

  const depthByNodeId = new Map<string, number>()
  if (pathEdges.length === 0) {
    sortedIds.forEach((nodeId, index) => depthByNodeId.set(nodeId, index))
  } else {
    sortedIds.forEach((nodeId) => depthByNodeId.set(nodeId, 0))
    for (const nodeId of orderedIds) {
      const nextDepth = (depthByNodeId.get(nodeId) ?? 0) + 1
      for (const edge of forwardEdges) {
        if (edge.sourceId === nodeId) {
          depthByNodeId.set(edge.targetId, Math.max(depthByNodeId.get(edge.targetId) ?? 0, nextDepth))
        }
      }
    }
  }

  const columns = new Map<number, string[]>()
  sortedIds.forEach((nodeId) => {
    const depth = depthByNodeId.get(nodeId) ?? 0
    columns.set(depth, [...(columns.get(depth) ?? []), nodeId])
  })
  const laneByNodeId = new Map<string, number>()
  const columnSizeByDepth = new Map<number, number>()
  for (const [depth, nodeIds] of columns.entries()) {
    nodeIds.sort((left, right) => (
      (nodeById.get(left)?.position.y ?? 0) - (nodeById.get(right)?.position.y ?? 0)
      || (sortedIndex.get(left) ?? 0) - (sortedIndex.get(right) ?? 0)
    ))
    columnSizeByDepth.set(depth, nodeIds.length)
    nodeIds.forEach((nodeId, index) => laneByNodeId.set(nodeId, index))
  }

  return {
    depthByNodeId,
    laneByNodeId,
    columnSizeByDepth,
    maxDepth: Math.max(...Array.from(depthByNodeId.values()), 0),
  }
}

function safeBasename(value: string): string {
  const basename = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  return basename || "rxncanvas-export"
}
