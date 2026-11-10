import { describe, expect, it } from "vitest"
import { buildProjectPackage, parseProjectPackage, type FlowEdge, type FlowNode } from "../domain/projectPackages"
import { createFlowEdgeSegment, createEdgeSegment } from "./canvasDrawing"
import { nearestConnectionMagnetTarget } from "./canvasConnectionMagnetism"
import { copyCanvasSelection, pasteCanvasClipboard } from "./canvasClipboardState"
import { deleteCanvasSelection } from "./canvasEditState"
import { defaultEnergyDisplayOptions, energyTableRows } from "./energyDisplay"
import { attachNodeToStepComposition } from "./stepCompositionAuthoring"

const nodes: FlowNode[] = [
  ["a", 0, 200, -100], ["b", 500, 200, -120], ["c", 500, 500, -110],
  ["mn", 70, -100, -10], ["salt", 600, -100, -5],
].map(([id, x, y, energy]) => ({
  id: String(id), label: String(id), formula: "", kind: "intermediate", method: "", solvent: "",
  position: { x: Number(x), y: Number(y) }, energyGas: Number(energy), energySolution: Number(energy), energyUnit: "kcal/mol",
}))
const edges: FlowEdge[] = [
  { id: "ab", sourceId: "a", targetId: "b", label: "path" },
  { id: "ac", sourceId: "a", targetId: "c", label: "path", stepRole: "branch" },
  { id: "add", sourceId: "mn", targetId: "b", label: "path", stepRole: "addition", pathEdgeId: "ab" },
  { id: "release", sourceId: "a", targetId: "salt", label: "path", stepRole: "release", pathEdgeId: "ab" },
]
const nodeMap = new Map(nodes.map((node) => [node.id, node]))

describe("step midpoint connections", () => {
  it("joins both curves at the exact main-edge midpoint and snaps additions there", () => {
    const midpoint = createEdgeSegment(nodes[0], nodes[1]).labelPoint
    const addition = createFlowEdgeSegment(edges[2], nodeMap, edges)!
    const release = createFlowEdgeSegment(edges[3], nodeMap, edges)!
    expect(addition.path.endsWith(`${midpoint.x} ${midpoint.y}`)).toBe(true)
    expect(release.path.startsWith(`M ${midpoint.x} ${midpoint.y} C`)).toBe(true)
    expect(nearestConnectionMagnetTarget({ nodes, edges, sourceId: "mn", current: midpoint, radius: 30 }))
      .toMatchObject({ pathEdgeId: "ab", point: midpoint })
    expect(nearestConnectionMagnetTarget({ nodes, edges, sourceId: "a", current: midpoint, radius: 30 })).toBeNull()
  })

  it("keeps coefficients and side species local to the chosen branch", () => {
    const rows = energyTableRows(nodes.map((node) => node.id === "mn" || node.id === "salt" ? { ...node, coefficient: 0.5 } : node), defaultEnergyDisplayOptions, edges)
    expect(rows.find((row) => row.nodeId === "b")?.relative).toBeCloseTo(-17.5)
    expect(rows.find((row) => row.nodeId === "c")?.relative).toBeCloseTo(-10)
  })

  it("persists the owning step and remaps it on copy/paste", () => {
    const project = buildProjectPackage({ id: "test", label: "Test", meta: "" }, [], nodes, edges, { x: 0, y: 0, zoom: 1 })
    expect(parseProjectPackage(JSON.stringify(project))?.edges?.find((edge) => edge.id === "add")?.pathEdgeId).toBe("ab")
    const collections = { nodes, edges, barriers: [] }
    const clipboard = copyCanvasSelection(collections, { nodeIds: nodes.map((node) => node.id), edgeIds: [], barrierIds: [] })
    const pasted = pasteCanvasClipboard(collections, clipboard)!
    expect(pasted.collections.edges.find((edge) => edge.id === "add-copy")?.pathEdgeId).toBe("ab-copy")
  })

  it("removes dependent curves with their main edge, retaining the species cards", () => {
    const result = deleteCanvasSelection({ nodes, edges, barriers: [] }, { nodeIds: [], edgeIds: ["ab"], barrierIds: [] })
    expect(result.edges.map((edge) => edge.id)).toEqual(["ac"])
    expect(result.nodes).toHaveLength(5)
    const partial = copyCanvasSelection({ nodes, edges, barriers: [] }, { nodeIds: ["mn", "b"], edgeIds: [], barrierIds: [] })!
    expect(partial.edges).toEqual([])
  })

  it("preserves shared species through save, copy and step deletion with branch-local energies", () => {
    const sharedAddition = attachNodeToStepComposition({ nodes, edges, nodeId: "mn", pathEdgeId: "ac", role: "addition", id: "add-ac" })!
    const shared = attachNodeToStepComposition({ ...sharedAddition, nodeId: "salt", pathEdgeId: "ac", role: "release", id: "release-ac" })!
    const project = buildProjectPackage({ id: "shared", label: "Shared", meta: "" }, [], shared.nodes, shared.edges, { x: 0, y: 0, zoom: 1 })
    const reopened = parseProjectPackage(JSON.stringify(project))!
    expect(reopened.edges?.map((edge) => [edge.id, edge.pathEdgeId])).toEqual([
      ["ab", undefined], ["ac", undefined], ["add", "ab"], ["release", "ab"], ["add-ac", "ac"], ["release-ac", "ac"],
    ])
    const rows = energyTableRows(reopened.nodes!, defaultEnergyDisplayOptions, reopened.edges)
    expect(rows.find((row) => row.nodeId === "b")?.relative).toBeCloseTo(-15)
    expect(rows.find((row) => row.nodeId === "c")?.relative).toBeCloseTo(-5)

    const collections = { nodes: shared.nodes, edges: shared.edges, barriers: [] }
    const copied = copyCanvasSelection(collections, { nodeIds: nodes.map((node) => node.id), edgeIds: [], barrierIds: [] })
    const pasted = pasteCanvasClipboard(collections, copied)!
    expect(pasted.collections.edges.filter((edge) => edge.sourceId === "mn-copy").map((edge) => edge.pathEdgeId)).toEqual(["ab-copy", "ac-copy"])
    expect(pasted.collections.edges.filter((edge) => edge.targetId === "salt-copy").map((edge) => edge.pathEdgeId)).toEqual(["ab-copy", "ac-copy"])

    const remaining = deleteCanvasSelection(collections, { nodeIds: [], edgeIds: ["ab"], barrierIds: [] })
    expect(remaining.edges.map((edge) => edge.id)).toEqual(["ac", "add-ac", "release-ac"])
    expect(remaining.nodes.filter((node) => node.pathRole === "participant").map((node) => node.id)).toEqual(["mn", "salt"])
    expect(energyTableRows(remaining.nodes, defaultEnergyDisplayOptions, remaining.edges).find((row) => row.nodeId === "c")?.relative).toBeCloseTo(-5)
  })
})
