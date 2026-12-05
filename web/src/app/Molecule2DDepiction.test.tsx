import { act, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { Molecule2DDepiction } from "./Molecule2DDepiction"
import type { CoordinateAtom } from "../domain/sourceParseTypes"

const depictionMocks = vi.hoisted(() => ({ render: vi.fn(), automatic: vi.fn() }))

vi.mock("./manualStructureDepiction", () => ({
  renderManualStructureSvg: depictionMocks.render,
}))

vi.mock("./automaticStructure", () => ({ automaticStructure: depictionMocks.automatic }))

const waterAtoms: CoordinateAtom[] = [
  { element: "O", x: 0, y: 0, z: 0 },
  { element: "H", x: 0, y: 0, z: 0.96 },
  { element: "H", x: 0.92, y: 0, z: -0.24 },
]

describe("Molecule2DDepiction", () => {
  beforeEach(() => {
    depictionMocks.render.mockReset()
    depictionMocks.render.mockResolvedValue('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L10 10"/></svg>')
    depictionMocks.automatic.mockReset()
    depictionMocks.automatic.mockResolvedValue({ molfile: "Indigo 2D Molfile", reactionBonds: [] })
  })

  it("renders the automatically laid-out structure instead of projecting the input geometry", async () => {
    render(<Molecule2DDepiction atoms={waterAtoms} formula="H2O" label="water" width={160} height={78} charge={0} spinMultiplicity={1} />)
    expect(screen.getByTestId("molecule-2d-depiction-placeholder")).toHaveAttribute("data-depiction-pending", "true")
    const depiction = await screen.findByRole("img", { name: "water 2D structure depiction" })
    expect(depiction.querySelector("img")).toBeInTheDocument()
    expect(depiction).not.toHaveAttribute("data-depiction-pending")
    expect(depictionMocks.automatic).toHaveBeenCalledWith(waterAtoms, 0, 1, undefined, true)
    expect(depictionMocks.render).toHaveBeenCalledWith("Indigo 2D Molfile", 160, 78)
  })

  it("displays manual drawings as isolated images rather than rebuilding single-bond sketches", async () => {
    const molfile = "User-edited Molfile"
    render(<Molecule2DDepiction atoms={waterAtoms} formula="H2O" label="manual image" width={160} height={78} manualMolfile={molfile} abbreviateGroups={false} />)

    await waitFor(() => {
      const depiction = screen.getByRole("img", { name: "manual image 2D structure depiction" })
      expect(depiction.querySelector("img")).toBeInTheDocument()
      expect(depiction.querySelector("svg")).not.toBeInTheDocument()
    })
    expect(depictionMocks.render).toHaveBeenCalledWith(molfile, 160, 78)
    expect(depictionMocks.automatic).not.toHaveBeenCalled()
  })

  it("regenerates the preview when automatic abbreviations are turned off", async () => {
    depictionMocks.automatic.mockImplementation(async (_atoms, _charge, _spin, _mode, abbreviateGroups) => ({
      molfile: abbreviateGroups ? "abbreviated" : "expanded", reactionBonds: [],
    }))
    const props = { atoms: waterAtoms, formula: "H2O", label: "water", width: 160, height: 78 }
    const { rerender } = render(<Molecule2DDepiction {...props} />)
    await waitFor(() => expect(depictionMocks.render).toHaveBeenCalledWith("abbreviated", 160, 78))
    rerender(<Molecule2DDepiction {...props} abbreviateGroups={false} />)
    await waitFor(() => expect(depictionMocks.render).toHaveBeenLastCalledWith("expanded", 160, 78))
  })

  it("does not attach generated SVG markup or handlers to the page", async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="window.injected=true"><script>window.injected=true</script></svg>'
    depictionMocks.render.mockResolvedValue(svg)
    render(<Molecule2DDepiction atoms={[]} formula="H2O" label="isolated" width={160} height={78} manualMolfile="isolated molfile" />)

    const depiction = await screen.findByRole("img", { name: "isolated 2D structure depiction" })
    expect(depiction.querySelector("svg, script, [onload]")).not.toBeInTheDocument()
    expect(decodeURIComponent(depiction.querySelector("img")!.getAttribute("src")!.split(",")[1])).toBe(svg)
  })

  it("keeps the selected drawing when an earlier rendering finishes late", async () => {
    let finishFirst!: (svg: string) => void
    depictionMocks.render
      .mockImplementationOnce(() => new Promise<string>((resolve) => { finishFirst = resolve }))
      .mockResolvedValueOnce('<svg><text>second structure</text></svg>')
    const { rerender } = render(<Molecule2DDepiction atoms={[]} formula="" label="first" width={160} height={78} manualMolfile="first" />)
    rerender(<Molecule2DDepiction atoms={[]} formula="" label="second" width={160} height={78} manualMolfile="second" />)
    const depiction = await screen.findByRole("img", { name: "second 2D structure depiction" })
    const src = depiction.querySelector("img")!.getAttribute("src")

    await act(async () => finishFirst('<svg><text>first structure</text></svg>'))

    expect(depiction.querySelector("img")!.getAttribute("src")).toBe(src)
  })

  it("shows unavailable rather than substituting a projected structure after rendering failure", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    depictionMocks.render.mockRejectedValue(new Error("Malformed molfile"))
    render(<Molecule2DDepiction atoms={waterAtoms} formula="H2O" label="broken manual" width={160} height={78} manualMolfile="broken" />)
    await waitFor(() => expect(warning).toHaveBeenCalled())

    expect(screen.getByTestId("molecule-2d-depiction-placeholder")).toBeInTheDocument()
    expect(screen.getByTestId("molecule-2d-depiction-placeholder")).not.toHaveAttribute("data-depiction-pending")
    expect(document.querySelector("svg line, img")).not.toBeInTheDocument()
    warning.mockRestore()
  })

  it("does not wait for a drawing when coordinates are unavailable", () => {
    render(<Molecule2DDepiction atoms={[]} formula="" label="missing" width={160} height={78} />)

    expect(screen.getByTestId("molecule-2d-depiction-placeholder")).not.toHaveAttribute("data-depiction-pending")
    expect(depictionMocks.automatic).not.toHaveBeenCalled()
    expect(depictionMocks.render).not.toHaveBeenCalled()
  })
})
