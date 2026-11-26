import { describe, expect, it } from "vitest"
import type { SourceFile } from "../domain/projectPackages"
import type { SourceParseResult } from "../domain/sourceParseTypes"
import { projectDocumentState, sameProjectDocumentState, sourceFilesWithSavedMetadata } from "./projectDocumentState"
import { buildProjectPackage } from "../domain/projectPackages"

function source(): SourceFile {
  const coordinatePreview = {
    atomCount: 1, has3d: true, elements: ["H"], previewKind: "text", atoms: [{ element: "H", x: 1, y: 2, z: 3 }],
  }
  const parse: SourceParseResult = {
    label: "H", sourceKind: "Gaussian", formula: "H", kind: "intermediate", method: "test", solvent: "none",
    energyGas: -1, energySolution: null, energyUnit: "hartree", parsed: true, parserId: "cclib", parserVersion: "test",
    objectCount: 1, warnings: [], coordinatePreview,
    candidates: [{
      candidateId: "candidate", objectIndex: 2, label: "H", formula: "H", charge: 0, spinMultiplicity: 2,
      method: "test", energyGas: -1, energySolution: null, energyUnit: "hartree", coordinatePreview: structuredClone(coordinatePreview),
      roleHint: "final", warnings: [],
    }],
  }
  return { id: "source", name: "H.log", kind: "Gaussian", size: 20, status: "parsed", preview: "raw", parse }
}

describe("saved source metadata", () => {
  it("opening reordered fields and loading coordinates do not dirty the document; graph edits do", () => {
    const file = { ...source(), checksum: "sha256:original", parseChecksum: "sha256:original" }
    const saved = buildProjectPackage({ id: "p", label: "Study", meta: "" }, [file], [{
      id: "c", label: "Path", nodes: [], edges: [], barriers: [], viewport: { x: 0, y: 0, zoom: 1 },
      selectedNodeIds: [], selectedEdgeIds: [], selectedBarrierIds: [],
      annotations: [{ id: "label", type: "text", text: "saved", position: { x: 1, y: 2 } }],
    }], { activeCanvasId: "c" })
    const input = { ...saved, canvases: saved.canvases!, activeCanvasId: saved.activeCanvasId! }
    const baseline = projectDocumentState(input)
    const reordered = structuredClone(input)
    reordered.canvases[0].annotations = [{ position: { y: 2, x: 1 }, text: "saved", type: "text", id: "label" }]
    reordered.files[0].parse!.coordinatePreview!.atoms = undefined
    expect(sameProjectDocumentState(projectDocumentState(reordered), baseline)).toBe(true)
    reordered.canvases[0].annotations = [{ id: "label", type: "text", text: "edited", position: { x: 1, y: 2 } }]
    expect(sameProjectDocumentState(projectDocumentState(reordered), baseline)).toBe(false)
  })
  it("preserves the source when only returned parse content or an already-known parse checksum differs", () => {
    const current = { ...source(), storedPath: "sources/H.log", parseChecksum: "original" }
    const files = [current]
    const saved = { ...structuredClone(current), parseChecksum: "saved", parse: { ...current.parse!, energyGas: -2 } }
    expect(sourceFilesWithSavedMetadata(files, [saved], files)).toBe(files)
    expect(current.parse!.energyGas).toBe(-1)
    expect(current.parseChecksum).toBe("original")
  })

  it.each([
    { size: 25 }, { preview: "saved" }, { sourcePath: "/session/H.log" },
    { storedPath: "sources/H.log" }, { checksum: "saved" }, { parseChecksum: "saved" },
  ])("applies changed metadata without replacing scientific content: %j", (metadata) => {
    const current = source()
    const saved = { ...structuredClone(current), ...metadata, parse: { ...current.parse!, energyGas: -2 } }
    const [merged] = sourceFilesWithSavedMetadata([current], [saved], [current])
    expect(merged).toEqual({ ...current, ...metadata })
    expect(merged.parse).toBe(current.parse)
  })

  it("does not apply a delayed receipt after the submitted source was edited", () => {
    const submitted = { ...source(), storedPath: "sources/H.log" }
    const saved = { ...structuredClone(submitted), storedPath: "sources/saved-H.log", checksum: "saved", parseChecksum: "saved", size: 25 }
    const changed = { ...submitted, parse: { ...submitted.parse!, energyGas: -2 } }
    const files = [changed]
    expect(sourceFilesWithSavedMetadata(files, [saved], [submitted])).toBe(files)
  })

  it("retains normalized metadata equivalence when raw values differ", () => {
    const current = { ...source(), size: NaN }
    const files = [current]
    expect(sourceFilesWithSavedMetadata(files, [{ ...current, size: 0 }], files)).toBe(files)
  })
})
