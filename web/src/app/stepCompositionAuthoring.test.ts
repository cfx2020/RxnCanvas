import { describe, expect, it } from "vitest"
import type { FlowEdge, FlowNode } from "../domain/projectPackages"
import { attachNodeToStepComposition } from "./stepCompositionAuthoring"

const nodes: FlowNode[] = ["a", "b", "c", "mn"].map((id) => ({
  id, label: id, formula: "", kind: "intermediate", method: "", solvent: "",
  energyGas: 0, energySolution: 0, energyUnit: "kcal/mol", position: { x: 0, y: 0 },
}))
const edges: FlowEdge[] = [
  { id: "ab", sourceId: "a", targetId: "b", label: "path" },
  { id: "ac", sourceId: "a", targetId: "c", label: "path" },
]
describe("step composition authoring", () => {
  it.each([
    ["addition", "addition"],
    ["release", "release"],
    ["addition", "release"],
  ] as const)("shares a participant across steps as %s and %s", (firstRole, secondRole) => {
    const first = attachNodeToStepComposition({ nodes, edges, nodeId: "mn", pathEdgeId: "ab", role: firstRole, id: "first" })!
    const second = attachNodeToStepComposition({ ...first, nodeId: "mn", pathEdgeId: "ac", role: secondRole, id: "second" })!
    expect(second.edges).toEqual([...first.edges, {
      id: "second", label: "path", stepRole: secondRole, pathEdgeId: "ac",
      sourceId: secondRole === "addition" ? "mn" : "a",
      targetId: secondRole === "addition" ? "c" : "mn",
    }])
    expect(second.nodes.find((node) => node.id === "mn")?.pathRole).toBe("participant")
  })

  it("changes a participant's role only on the chosen step and ignores duplicate connections", () => {
    const first = attachNodeToStepComposition({ nodes, edges, nodeId: "mn", pathEdgeId: "ab", role: "addition", id: "first" })!
    const second = attachNodeToStepComposition({ ...first, nodeId: "mn", pathEdgeId: "ac", role: "addition", id: "second" })!
    const changed = attachNodeToStepComposition({ ...second, nodeId: "mn", pathEdgeId: "ac", role: "release", id: "changed" })!
    expect(changed.edges.map((edge) => edge.id)).toEqual(["ab", "ac", "first", "changed"])
    expect(changed.edges.at(-1)?.stepRole).toBe("release")
    expect(attachNodeToStepComposition({ ...changed, nodeId: "mn", pathEdgeId: "ac", role: "release", id: "duplicate" })).toBeNull()
  })
  it("rejects missing steps and path states as side species", () => {
    for (const [nodeId, pathEdgeId] of [["a", "ab"], ["c", "ab"], ["mn", "missing"]]) {
      expect(attachNodeToStepComposition({ nodes, edges, nodeId, pathEdgeId, role: "addition", id: "side" })).toBeNull()
    }
  })
})
