import type { FlowEdge, FlowNode } from "@/domain/projectPackages"

// Illustrative energies in Hartree. Only the development catalog loads this fixture.
const energies = [
  { id: "reactants", label: "Reactant pair", kind: "reactant", energyGas: -386.642718, energySolution: -386.577130 },
  { id: "ts-endo", label: "TS-endo", kind: "transition", energyGas: -386.607223, energySolution: -386.547813 },
  { id: "product", label: "Endo adduct", kind: "product", energyGas: -386.671430, energySolution: -386.594206 },
] satisfies Pick<FlowNode, "id" | "label" | "kind" | "energyGas" | "energySolution">[]

export const exampleNodes: FlowNode[] = energies.map((node, index) => ({
  ...node, formula: "C10H12", method: "ωB97X-D / def2-TZVP", solvent: "Toluene",
  charge: 0, spinMultiplicity: 1, energyUnit: "hartree", sourceStatus: "demo", position: { x: index * 300, y: 0 },
  energyTable: { egasHartree: node.energyGas, gsolHartree: node.energySolution },
}))

export const exampleEdges: FlowEdge[] = [
  { id: "approach", sourceId: "reactants", targetId: "ts-endo", label: "" },
  { id: "closure", sourceId: "ts-endo", targetId: "product", label: "" },
]
