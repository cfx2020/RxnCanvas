import { beforeEach, describe, expect, it, vi } from "vitest"
import { renderManualStructureSvg } from "./manualStructureDepiction"

const mocks = vi.hoisted(() => ({
  deserialize: vi.fn(),
  rescale: vi.fn(),
  setMolecule: vi.fn(),
  remove: vi.fn(),
  renderOptions: vi.fn(),
}))

vi.mock("ketcher-core", () => ({
  StereLabelStyleType: { IUPAC: "Iupac" },
  MolSerializer: class {
    deserialize = mocks.deserialize
  },
  Render: class {
    paper = { remove: mocks.remove }
    constructor(private host: HTMLElement, options: unknown) {
      mocks.renderOptions(options)
    }
    setMolecule(structure: { source: string }) {
      mocks.setMolecule(structure)
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
      const text = document.createElementNS("http://www.w3.org/2000/svg", "text")
      text.textContent = structure.source
      svg.append(text)
      this.host.append(svg)
    }
  },
}))

const orderedMolfile = [
  "Bond order and stereo",
  "  RxnCanvas",
  "",
  "  4  3  0  0  0  0            999 V2000",
  "    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0",
  "    1.4000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0",
  "    2.8000    0.0000    0.0000 N   0  0  0  0  0  0  0  0  0  0  0  0",
  "   -1.0000    1.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0",
  "  1  2  2  0  0  0  0",
  "  2  3  3  0  0  0  0",
  "  1  4  1  1  0  0  0",
  "M  END",
].join("\n")

describe("manual structure depiction", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.deserialize.mockImplementation((source: string) => ({
      source,
      atoms: new Map([[0, {}]]),
      rescale: mocks.rescale,
    }))
  })

  it("passes complete bond orders and stereo to Ketcher and removes the measuring surface", async () => {
    const before = document.body.innerHTML
    const svg = await renderManualStructureSvg(orderedMolfile, 264, 236)

    expect(mocks.deserialize).toHaveBeenCalledWith(orderedMolfile)
    expect(mocks.setMolecule).toHaveBeenCalledWith(expect.objectContaining({ source: orderedMolfile }))
    expect(mocks.renderOptions).toHaveBeenCalledWith(expect.objectContaining({ showValence: false, stereoLabelStyle: "Iupac" }))
    expect(svg).toContain("<svg")
    expect(mocks.remove).toHaveBeenCalledOnce()
    expect(document.body.innerHTML).toBe(before)
  })

  it("deduplicates matching requests without confusing drawings with colliding short hashes", async () => {
    const first = orderedMolfile.replace("Bond order and stereo", "Aa")
    const second = orderedMolfile.replace("Bond order and stereo", "BB")
    const [a, repeated, b] = await Promise.all([
      renderManualStructureSvg(first, 160, 78),
      renderManualStructureSvg(first, 160, 78),
      renderManualStructureSvg(second, 160, 78),
    ])

    expect(a).toBe(repeated)
    expect(a).not.toBe(b)
    expect(mocks.deserialize).toHaveBeenCalledTimes(2)
  })

  it("cleans up after a drawing error and allows the same request to be retried", async () => {
    const before = document.body.innerHTML
    mocks.setMolecule.mockImplementationOnce(() => { throw new Error("Drawing failed") })
    await expect(renderManualStructureSvg(orderedMolfile, 300, 250)).rejects.toThrow("Drawing failed")
    expect(document.body.innerHTML).toBe(before)

    await expect(renderManualStructureSvg(orderedMolfile, 300, 250)).resolves.toContain("<svg")
  })
})
