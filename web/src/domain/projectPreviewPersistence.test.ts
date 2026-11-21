import { describe, expect, it } from "vitest"
import { projectDocumentState, sameProjectDocumentState } from "../app/projectDocumentState"
import { serializeProjectPackage } from "../app/projectPackageWorkflow"
import { buildProjectPackage, parseProjectPackage, stringifyProjectPackage } from "./projectPackages"
import type { CoordinatePreview, ParseCandidate, SourceParseResult } from "./sourceParseTypes"

function preview(z = 0.74): CoordinatePreview {
  return {
    atomCount: 2, has3d: true, elements: ["H"], previewKind: "text",
    atoms: [{ element: "H", x: 0, y: 0, z: 0 }, { element: "H", x: 0, y: 0, z }],
    vibrationModes: [-42, 10].map((frequencyCm1, modeIndex) => ({
      modeId: `mode-${modeIndex}`, modeIndex, frequencyCm1,
      kind: frequencyCm1 < 0 ? "imaginary" : "real", source: "cclib",
      displacements: [{ atomIndex: 0, dx: 0.1, dy: 0, dz: 0 }, { atomIndex: 1, dx: -0.1, dy: 0, dz: 0 }],
    })),
  }
}

function candidate(coordinatePreview: CoordinatePreview | null, objectIndex: number): ParseCandidate {
  return {
    candidateId: "same-id", objectIndex, coordinatePreview, label: `H2-${objectIndex}`, formula: "H2",
    charge: 0, spinMultiplicity: 1, method: "B3LYP", energyGas: -1.2 - objectIndex,
    energySolution: null, energyUnit: "hartree", roleHint: "final", warnings: [],
  }
}

function projectPackage(summary: CoordinatePreview | null = preview(), candidates = [candidate(preview(), 8)], stored = true) {
  const parse: SourceParseResult = {
    label: "H2", sourceKind: "Gaussian", formula: "H2", kind: "transition", method: "B3LYP", solvent: "water",
    energyGas: -1.2, energySolution: null, energyUnit: "hartree", parsed: true,
    parserId: "cclib", parserVersion: "test", objectCount: candidates.length, warnings: [], candidates,
    coordinatePreview: summary, energyTable: { egasHartree: -1.2, ggasHartree: -1.19 },
  }
  return buildProjectPackage({ id: "study", label: "H2", meta: "open" }, [{
    id: "source", name: "H2.log", kind: "Gaussian", size: 20, status: "parsed", preview: "raw", parse,
    ...(stored ? { storedPath: "sources/H2.log" } : {}),
  }], [{
    id: "canvas", label: "Path", nodes: [], edges: [], barriers: [], viewport: { x: 0, y: 0, zoom: 1 },
    selectedNodeIds: [], selectedEdgeIds: [], selectedBarrierIds: [],
  }], { activeCanvasId: "canvas", savedAt: "2026-11-21T00:00:00.000Z" })
}

describe("project preview persistence", () => {
  it.each([true, false])("roundtrips exact scientific values and dirty state (stored source: %s)", (stored) => {
    const original = projectPackage(preview(), [candidate(preview(), 8)], stored)
    const before = JSON.stringify(original)
    const compact = stringifyProjectPackage(original)
    expect(JSON.parse(compact).files[0].parse.coordinatePreview).toEqual({ candidateIndex: 0 })
    const restored = parseProjectPackage(compact)!
    expect(restored).toEqual(parseProjectPackage(before))
    expect(restored.files[0].parse!.coordinatePreview).toBe(restored.files[0].parse!.candidates[0].coordinatePreview)
    expect(stringifyProjectPackage(restored)).toBe(compact)
    expect(JSON.stringify(original)).toBe(before)
    const originalInput = { ...original, canvases: original.canvases!, activeCanvasId: original.activeCanvasId! }
    const restoredInput = { ...restored, canvases: restored.canvases!, activeCanvasId: restored.activeCanvasId! }
    expect(sameProjectDocumentState(projectDocumentState(restoredInput), projectDocumentState(originalInput))).toBe(true)
    expect(JSON.parse(serializeProjectPackage(originalInput, "desktop").content).files[0].parse.coordinatePreview).toEqual({ candidateIndex: 0 })
  })

  it("uses the matching array position despite nonsequential objectIndex and duplicate candidate IDs", () => {
    const original = projectPackage(preview(), [candidate(preview(0.9), 8), candidate(preview(), 21)])
    const content = stringifyProjectPackage(original)
    expect(JSON.parse(content).files[0].parse.coordinatePreview).toEqual({ candidateIndex: 1 })
    expect(parseProjectPackage(content)).toEqual(parseProjectPackage(JSON.stringify(original)))
  })

  it.each([
    { summary: null, candidates: [candidate(preview(), 8)] },
    { summary: preview(1.1), candidates: [candidate(preview(), 8)] },
    { summary: preview(), candidates: [] },
  ])("keeps an independent or null summary inline", ({ summary, candidates }) => {
    const original = projectPackage(summary, candidates)
    const content = stringifyProjectPackage(original)
    expect(JSON.parse(content).files[0].parse.coordinatePreview).toEqual(JSON.parse(JSON.stringify(original.files[0].parse!.coordinatePreview)))
    expect(parseProjectPackage(content)).toEqual(parseProjectPackage(JSON.stringify(original)))
  })

  it("retains the existing warning content and count when a referenced preview needs validation", () => {
    const raw = JSON.parse(JSON.stringify(projectPackage()))
    const malformed = { ...preview(), vibrationModes: [{ ...preview().vibrationModes![0], displacements: [{ atomIndex: 0, dx: 0, dy: 0, dz: 0 }] }] }
    raw.files[0].parse.coordinatePreview = malformed
    raw.files[0].parse.candidates[0].coordinatePreview = malformed
    const expected = parseProjectPackage(JSON.stringify(raw))!
    raw.files[0].parse.coordinatePreview = { candidateIndex: 0 }
    const restored = parseProjectPackage(JSON.stringify(raw))!
    expect(restored).toEqual(expected)
    expect(restored.files[0].parse!.warnings).toHaveLength(2)
  })

  it.each([-1, 0.5, 2, "0", null])("rejects invalid reference index %s", (candidateIndex) => {
    const raw = JSON.parse(JSON.stringify(projectPackage()))
    raw.files[0].parse.coordinatePreview = { candidateIndex }
    expect(parseProjectPackage(JSON.stringify(raw))).toBeNull()
  })

  it.each([null, { candidateIndex: 0 }, { atoms: [] }])("rejects missing or non-preview reference targets", (target) => {
    const raw = JSON.parse(JSON.stringify(projectPackage()))
    raw.files[0].parse.coordinatePreview = { candidateIndex: 0 }
    raw.files[0].parse.candidates[0].coordinatePreview = target
    expect(parseProjectPackage(JSON.stringify(raw))).toBeNull()
  })

  it("rejects a reference mixed with an inline preview", () => {
    const raw = JSON.parse(JSON.stringify(projectPackage()))
    raw.files[0].parse.coordinatePreview = { ...preview(), candidateIndex: 0 }
    expect(parseProjectPackage(JSON.stringify(raw))).toBeNull()
  })
})
