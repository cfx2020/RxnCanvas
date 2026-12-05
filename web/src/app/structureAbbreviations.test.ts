import { describe, expect, it } from "vitest"
import { selectStructureAbbreviations, type KetMolecule } from "./structureAbbreviations"

function chain(count: number): KetMolecule {
  return {
    type: "molecule",
    atoms: Array.from({ length: count }, (_, index) => ({
      label: "C", mapping: index + 1, location: [index, 0, 0],
    })),
    bonds: Array.from({ length: count - 1 }, (_, index) => ({ type: 1, atoms: [index, index + 1] })),
  }
}

describe("automatic abbreviation selection", () => {
  it("keeps small clear drawings explicit and selects groups in complex drawings", () => {
    const candidates = [
      { label: "Bn", atomMaps: [1, 2, 3, 4, 5, 6, 7] },
      { label: "Ph", atomMaps: [2, 3, 4, 5, 6, 7] },
      { label: "Boc", atomMaps: [24, 25, 26, 27, 28, 29, 30] },
    ]
    expect(selectStructureAbbreviations(chain(14), candidates.slice(0, 2))).toEqual([])
    expect(selectStructureAbbreviations(chain(23), candidates.slice(0, 2))).toEqual([])
    expect(selectStructureAbbreviations(chain(24), candidates.slice(0, 2)).map(group => group.label)).toEqual(["Bn"])
    expect(selectStructureAbbreviations(chain(30), candidates).map(group => group.label)).toEqual(["Bn", "Boc"])
  })

  it("uses actual 2D crowding to select a group in a smaller drawing", () => {
    const molecule = chain(16)
    molecule.atoms[0].location = [12, 0.1, 0]
    const group = { label: "tBu", atomMaps: [1, 2, 3, 4] }
    expect(selectStructureAbbreviations(molecule, [group])).toEqual([group])
  })

  it("keeps a visible core and never creates overlapping or whole-molecule groups", () => {
    const candidates = [
      { label: "whole", atomMaps: Array.from({ length: 30 }, (_, index) => index + 1) },
      { label: "Boc", atomMaps: [1, 2, 3, 4, 5, 6, 7] },
      { label: "tBu", atomMaps: [1, 2, 3, 4] },
      { label: "TMS", atomMaps: [20, 21, 22, 23] },
      { label: "Et", atomMaps: [29, 30] },
    ]
    expect(selectStructureAbbreviations(chain(30), candidates).map(group => group.label)).toEqual(["Boc", "TMS"])
  })

  it("allows a bulky protecting group while retaining the explicit molecular core", () => {
    const group = { label: "TBDPS", atomMaps: Array.from({ length: 17 }, (_, index) => index + 1) }
    expect(selectStructureAbbreviations(chain(28), [group])).toEqual([group])
  })
})
