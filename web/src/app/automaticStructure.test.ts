import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  perceive: vi.fn(),
  layout: vi.fn(),
  convert: vi.fn(),
  destroy: vi.fn(),
}))

vi.mock("./browserEngine", () => ({ perceiveBrowserStructure: mocks.perceive }))
vi.mock("ketcher-standalone/dist/binaryWasmNoRender", () => ({
  StandaloneStructServiceProvider: class {
    createStructService() {
      return { layout: mocks.layout, convert: mocks.convert, destroy: mocks.destroy }
    }
  },
}))

describe("automatic structures", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    delete window.rxncanvasDesktop
    mocks.perceive.mockResolvedValue({ molfile: "perceived 3D", charge: 0, spinMultiplicity: 1, formalCharge: 0, warnings: [], reactionBonds: [], abbreviationCandidates: [] })
    mocks.layout.mockImplementation(async ({ struct }) => ({ struct: `layout:${struct}` }))
    mocks.convert.mockImplementation(async ({ struct }) => ({ struct: `cdxml:${struct}` }))
  })

  it("shares Indigo layout across preview, editor, and export without changing source coordinates", async () => {
    const { automaticStructure } = await import("./automaticStructure")
    const atoms = [{ element: "N", x: 1, y: 2, z: 3 }]
    const before = JSON.stringify(atoms)
    const result = await Promise.all([
      automaticStructure(atoms, 0, 1),
      automaticStructure([...atoms], 0, 1),
    ])
    expect(result).toEqual(Array(2).fill({ molfile: "layout:perceived 3D", reactionBonds: [] }))
    expect(mocks.perceive).toHaveBeenCalledTimes(1)
    expect(mocks.perceive).toHaveBeenCalledWith({ atoms, charge: 0, spinMultiplicity: 1 })
    expect(mocks.layout).toHaveBeenCalledWith({ struct: "perceived 3D", output_format: "chemical/x-mdl-molfile" })
    expect(JSON.stringify(atoms)).toBe(before)
    expect(mocks.destroy).not.toHaveBeenCalled()
  })

  it("retries failed generation and keeps different electronic states separate", async () => {
    const { automaticStructure } = await import("./automaticStructure")
    const atoms = [{ element: "N", x: 0, y: 0, z: 0 }]
    mocks.perceive.mockRejectedValueOnce(new Error("Engine unavailable"))
    await expect(automaticStructure(atoms, 0, 1)).rejects.toThrow("Engine unavailable")
    await expect(automaticStructure(atoms, 0, 1)).resolves.toEqual({ molfile: "layout:perceived 3D", reactionBonds: [] })
    await automaticStructure(atoms, 1, 2)
    expect(mocks.perceive).toHaveBeenCalledTimes(3)
  })

  it("keeps reaction annotations separate from the normal preview cache", async () => {
    const { automaticStructure } = await import("./automaticStructure")
    const atoms = [{ element: "N", x: 0, y: 0, z: 0 }]
    const mode = {
      modeId: "1", modeIndex: 0, frequencyCm1: -100, kind: "imaginary" as const, source: "cclib" as const,
      displacements: [{ atomIndex: 0, dx: 1, dy: 0, dz: 0 }],
    }
    await automaticStructure(atoms, 0, 1)
    const reactionBonds = [{ beginAtomMap: 1, endAtomMap: 2 }]
    mocks.perceive.mockResolvedValueOnce({ molfile: "mapped structure", warnings: [], reactionBonds, abbreviationCandidates: [] })
    const result = await automaticStructure(atoms, 0, 1, mode)
    expect(result).toEqual({ molfile: "layout:mapped structure", reactionBonds })
    expect(mocks.perceive).toHaveBeenLastCalledWith({ atoms, charge: 0, spinMultiplicity: 1, vibrationMode: mode })
    expect(mocks.perceive).toHaveBeenCalledTimes(2)
    await expect(automaticStructure(atoms, 0, 1)).resolves.toEqual({ molfile: "layout:perceived 3D", reactionBonds: [] })
  })

  it("uses the desktop engine without sending a browser request", async () => {
    const { automaticStructure } = await import("./automaticStructure")
    const perceiveStructure = vi.fn().mockResolvedValue({ ok: true, data: { molfile: "desktop", warnings: [], reactionBonds: [], abbreviationCandidates: [] } })
    window.rxncanvasDesktop = { perceiveStructure } as any
    await expect(automaticStructure([{ element: "He", x: 0, y: 0, z: 0 }])).resolves.toEqual({ molfile: "layout:desktop", reactionBonds: [] })
    expect(mocks.perceive).not.toHaveBeenCalled()
    expect(perceiveStructure).toHaveBeenCalled()
  })

  it("serializes layout and export through one Indigo runtime and recovers after an error", async () => {
    const { automaticStructure } = await import("./automaticStructure")
    const { withIndigo } = await import("./indigoService")
    let release!: (value: { struct: string }) => void
    mocks.layout.mockImplementationOnce(() => new Promise((resolve) => { release = resolve }))
    const first = automaticStructure([{ element: "He", x: 0, y: 0, z: 0 }])
    await vi.waitFor(() => expect(mocks.layout).toHaveBeenCalledTimes(1))
    mocks.convert.mockRejectedValueOnce(new Error("Export failed"))
    const conversion = withIndigo((service) => service.convert({
      struct: "manual",
      output_format: "chemical/x-cdxml" as any,
    }))
    const conversionCheck = expect(conversion).rejects.toThrow("Export failed")
    const second = automaticStructure([{ element: "Ne", x: 0, y: 0, z: 0 }])
    await vi.waitFor(() => expect(mocks.perceive).toHaveBeenCalledTimes(2))
    expect(mocks.layout).toHaveBeenCalledTimes(1)
    expect(mocks.convert).not.toHaveBeenCalled()
    release({ struct: "first layout" })
    await expect(first).resolves.toEqual({ molfile: "first layout", reactionBonds: [] })
    await conversionCheck
    await expect(second).resolves.toEqual({ molfile: "layout:perceived 3D", reactionBonds: [] })
    expect(mocks.destroy).not.toHaveBeenCalled()
  })

  it("records charge mismatches once without blocking generation", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    try {
      const { automaticStructure } = await import("./automaticStructure")
      mocks.perceive.mockResolvedValue({
        molfile: "charged", charge: 1, spinMultiplicity: 2, formalCharge: 0, warnings: ["Unknown charge location"], reactionBonds: [], abbreviationCandidates: [],
      })
      const atoms = [{ element: "N", x: 0, y: 0, z: 0 }]
      await automaticStructure(atoms, 1, 2)
      await automaticStructure(atoms, 1, 2)
      expect(warn).toHaveBeenCalledExactlyOnceWith("RxnCanvas automatic structure", {
        charge: 1, spinMultiplicity: 2, formalCharge: 0, warnings: ["Unknown charge location"],
      })
    } finally {
      warn.mockRestore()
    }
  })

  it("can turn abbreviations off and back on without reusing the other depiction", async () => {
    const { automaticStructure } = await import("./automaticStructure")
    const atoms = [{ element: "C", x: 1, y: 0, z: 0 }]
    const molecule = {
      type: "molecule",
      atoms: Array.from({ length: 24 }, (_, i) => ({ label: "C", mapping: i + 1, location: [i, 0, 0] })),
      bonds: Array.from({ length: 23 }, (_, i) => ({ type: 1, atoms: [i, i + 1] })),
    }
    mocks.perceive.mockResolvedValue({
      molfile: "mapped structure", warnings: [], reactionBonds: [],
      abbreviationCandidates: [{ label: "Ph", atomMaps: [1, 2, 3, 4, 5, 6] }],
    })
    mocks.layout.mockImplementation(async ({ struct, output_format }) => ({
      struct: output_format === "chemical/x-indigo-ket"
        ? JSON.stringify({ root: { nodes: [{ $ref: "mol0" }] }, mol0: molecule })
        : struct,
    }))

    const automatic = await automaticStructure(atoms)
    expect(JSON.parse(automatic.molfile).mol0.sgroups).toHaveLength(1)
    const expanded = await automaticStructure(atoms, null, null, undefined, false)
    const fullMolecule = JSON.parse(expanded.molfile).mol0
    expect(fullMolecule.sgroups).toBeUndefined()
    expect(fullMolecule.atoms).toEqual(molecule.atoms.map(({ mapping: _mapping, ...atom }) => atom))
    expect(fullMolecule.bonds).toEqual(molecule.bonds)
    expect(await automaticStructure(atoms)).toBe(automatic)
    expect(await automaticStructure(atoms, null, null, undefined, false)).toBe(expanded)
    expect(mocks.perceive).toHaveBeenCalledTimes(2)
  })

  it("lays out before selecting groups and preserves identities across disconnected fragments", async () => {
    const { automaticStructure } = await import("./automaticStructure")
    const molecule = (offset: number) => ({
      type: "molecule",
      atoms: Array.from({ length: 24 }, (_, i) => ({ label: "C", mapping: offset + 24 - i, location: [i, 0, 0] })),
      bonds: Array.from({ length: 23 }, (_, i) => ({ type: 1, atoms: [i, i + 1] })),
    })
    const ket = {
      root: { nodes: [{ $ref: "mol0" }, { $ref: "mol1" }] },
      mol0: molecule(100),
      mol1: molecule(0),
    }
    mocks.perceive.mockResolvedValue({
      molfile: "mapped structure", warnings: [], reactionBonds: [],
      abbreviationCandidates: [{ label: "Ph", atomMaps: [3, 1, 2, 4, 5, 6] }],
    })
    mocks.layout.mockImplementation(async ({ struct, output_format }) => ({
      struct: output_format === "chemical/x-indigo-ket" ? JSON.stringify(ket) : `layout:${struct}`,
    }))
    await automaticStructure([{ element: "C", x: 1, y: 0, z: 0 }])
    expect(mocks.layout.mock.calls[0][0]).toEqual({ struct: "mapped structure", output_format: "chemical/x-indigo-ket" })
    const input = JSON.parse(mocks.layout.mock.calls[1][0].struct)
    expect(input.mol1.sgroups).toEqual([{ type: "SUP", atoms: [21, 23, 22, 20, 19, 18], name: "Ph", expanded: false }])
    expect(input.mol0.sgroups).toBeUndefined()
    expect(input.mol0.atoms.every((atom: any) => atom.mapping === undefined)).toBe(true)
    expect(input.mol1.atoms.every((atom: any) => atom.mapping === undefined)).toBe(true)
    expect(input.mol1.bonds).toEqual(ket.mol1.bonds)

    const reactionBonds = [{ beginAtomMap: 102, endAtomMap: 104 }]
    mocks.perceive.mockResolvedValue({
      molfile: "mapped structure", warnings: [], reactionBonds,
      abbreviationCandidates: [{ label: "Ph", atomMaps: [3, 1, 2, 4, 5, 6] }],
    })
    await automaticStructure([{ element: "C", x: 2, y: 0, z: 0 }])
    expect(JSON.parse(mocks.layout.mock.calls[3][0].struct).mol0.atoms).toEqual(ket.mol0.atoms)

    mocks.layout.mockResolvedValueOnce({ struct: JSON.stringify({ ...ket, mol1: { type: "molecule", atoms: [], bonds: [] } }) })
    await expect(automaticStructure([{ element: "C", x: 3, y: 0, z: 0 }])).rejects.toThrow("atom mapping")
  })
})
