import { expect, it } from "vitest"
import type { FlowEdge, FlowNode } from "../../domain/projectPackages"
import { barrierOf, buildComparisonModel, convert, numberText } from "./model"

function node(id: string, gas: number | null, solution: number | null, kind: FlowNode["kind"] = "intermediate"): FlowNode {
  return { id, label: id, kind, formula: "", method: "", solvent: "", energyGas: gas, energySolution: solution,
    energyUnit: "kcal/mol", position: { x: 0, y: 0 } }
}
const step = (sourceId: string, targetId: string): FlowEdge => ({ id: `${sourceId}-${targetId}`, sourceId, targetId, label: "" })

it("uses the selected walk and phase for the barrier at a shared transition state", () => {
  const nodes = [node("A", 0, 0), node("B", -5, 2), node("C", -2, -4), node("TS", 11, 13, "transition"), node("Ligand", 0, 0)]
  const edges = [step("A", "B"), step("A", "C"), step("B", "TS"), step("C", "TS"),
    { ...step("Ligand", "B"), stepRole: "addition" as const, pathEdgeId: "A-B" }]
  const { routes, byId } = buildComparisonModel(nodes, edges)
  expect(routes.map(route => route.ids)).toEqual([["A", "B", "TS"], ["A", "C", "TS"]])
  expect(byId.has("Ligand")).toBe(false)
  const ts = byId.get("TS")!
  expect(barrierOf(ts, routes[0], byId, "gas")).toMatchObject({ ref: { id: "B" }, value: 16 })
  expect(barrierOf(ts, routes[0], byId, "solution")).toMatchObject({ ref: { id: "A" }, value: 13 })
  expect(barrierOf(ts, routes[1], byId, "solution")).toMatchObject({ ref: { id: "C" }, value: 17 })
})

it("keeps isolated and missing-energy states distinct and never invents a connection", () => {
  const model = buildComparisonModel([node("A", 1, 0), node("TS", 2, null, "transition")], [])
  expect(model.edges).toEqual([])
  expect(model.routes.map(route => route.ids)).toEqual([["A"], ["TS"]])
  const state = model.byId.get("TS")!
  expect(numberText(state.solution)).toBe("—")
  expect(barrierOf(state, model.routes[1], model.byId, "gas")).toBeNull()
  expect(numberText(convert(1, "hartree"), 6)).toBe("0.001594")
  expect(numberText(-0.001, 1)).toBe("0.0")
})

it("uses each independent path reference for both energy sources", () => {
  const nodes = [node("A", 100, 90), { ...node("B", 120, 100), energyReference: true },
    { ...node("C", 1000, 900), energyReference: true }, node("D", 1030, 940, "transition")]
  const model = buildComparisonModel(nodes, [step("A", "B"), step("C", "D")])
  expect(model.states.map(state => [state.gas, state.solution])).toEqual([[-20, -10], [0, 0], [0, 0], [30, 40]])
  expect(barrierOf(model.byId.get("D")!, model.routes[1], model.byId, "solution")?.value).toBe(40)
})
