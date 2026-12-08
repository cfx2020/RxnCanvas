import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { FlowNode, SourceFile } from "../domain/projectPackages"
import type { ParseCandidate, SourceParseResult } from "../domain/sourceParseTypes"
import {
  CandidateReviewSheet,
  InspectorPanel,
  NodeInspector,
  StructurePreviewDialog,
  sourceFileForNode,
  sourceFilesForNode,
} from "./InspectorPanels"
import { defaultEnergyDisplayOptions, energyTableRows } from "./energyDisplay"
import { candidateReviewKey, nodeKindFromCandidate, type CandidateReviewEntry } from "./importRegistration"

const heavyEditorPreloadMocks = vi.hoisted(() => ({
  preload3Dmol: vi.fn(() => Promise.resolve({})),
  preloadKetcherEditorHost: vi.fn(() => Promise.resolve({})),
}))

vi.mock("./Molecule3DmolViewer.loader", () => ({
  load3DmolModule: vi.fn(() => Promise.resolve({})),
  preload3Dmol: heavyEditorPreloadMocks.preload3Dmol,
}))

vi.mock("./KetcherEditorHost.loader", () => ({
  loadKetcherEditorHostModule: vi.fn(() => Promise.resolve({})),
  preloadKetcherEditorHost: heavyEditorPreloadMocks.preloadKetcherEditorHost,
}))

const baseNode: FlowNode = {
  id: "ts-node",
  label: "TS node",
  formula: "C2H4",
  kind: "transition",
  method: "wB97X-D",
  solvent: "Toluene",
  energyGas: -100.1,
  energySolution: -100.05,
  energyUnit: "hartree",
  sourceStatus: "parsed",
  sourceFileId: "source-a",
  sourceCandidateId: "candidate-a",
  charge: 0,
  spinMultiplicity: 1,
  position: { x: 0, y: 0 },
}

const candidate: ParseCandidate = {
  candidateId: "candidate-a",
  objectIndex: 0,
  label: "TS candidate",
  formula: "C2H4",
  charge: 0,
  spinMultiplicity: 1,
  method: "wB97X-D",
  energyGas: -100.1,
  energySolution: -100.05,
  energyUnit: "hartree",
  coordinatePreview: {
    atomCount: 3,
    has3d: true,
    elements: ["C", "H", "O"],
    atoms: [
      { element: "C", x: 0, y: 0, z: 0 },
      { element: "O", x: 1.2, y: 0, z: 0 },
      { element: "H", x: -0.5, y: 0.9, z: 0.2 },
    ],
    previewKind: "text",
  },
  roleHint: "final",
  warnings: [],
}

function sourceParseResult(candidates: ParseCandidate[] = [candidate]): SourceParseResult {
  return {
    label: "geometry",
    sourceKind: "Gaussian",
    formula: "C2H4",
    kind: "intermediate",
    method: "wB97X-D",
    solvent: "Toluene",
    energyGas: -100.1,
    energySolution: -100.05,
    energyUnit: "hartree",
    parsed: true,
    parserId: "gaussian-log-text-preview",
    parserVersion: "0.2.1",
    objectCount: candidates.length,
    warnings: [{ code: "multiple_candidates", message: "Choose the candidate to register.", target: "geometry.log" }],
    candidates,
    coordinatePreview: candidate.coordinatePreview,
  }
}

function sourceFile(parse = sourceParseResult()): SourceFile {
  return {
    id: "source-a",
    name: "geometry.log",
    kind: "Gaussian",
    size: 2048,
    status: "parsed",
    preview: "SCF Done: E(RwB97XD) = -100.1",
    parse,
  }
}

function solutionSourceFile(): SourceFile {
  return {
    ...sourceFile(),
    id: "source-a-sol",
    name: "geometry-sol.log",
    kind: "Gaussian",
    storedPath: "sources/geometry-sol.log",
  }
}

describe("InspectorPanels", () => {
  beforeEach(() => {
    heavyEditorPreloadMocks.preload3Dmol.mockClear()
    heavyEditorPreloadMocks.preloadKetcherEditorHost.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("distinguishes gas and solution free energies without treating a generic energy as Gsol", () => {
    const node: FlowNode = {
      ...baseNode,
      label: "INT2-S",
      energyGas: -8118.956459,
      energySolution: -8120.818282,
      energyTable: {
        egasHartree: -8118.956459,
        ggasHartree: -8116.568542,
        ggas1mHartree: -8116.565523,
        esolHartree: -8123.209218,
        gsolHartree: -8120.818282,
      },
    }
    const props = {
      row: null,
      file: sourceFile(),
      energyDisplayOptions: { ...defaultEnergyDisplayOptions },
      onReviewCandidates: vi.fn(),
      onOpenSourceFile: vi.fn(),
    }
    const view = render(<NodeInspector {...props} node={node} />)
    const gasValue = screen.getByTitle("Ggas · Gas-phase Gibbs free energy")
    const solutionValue = screen.getByTitle("Gsol · Solution-phase Gibbs free energy")
    expect(gasValue.closest("div")).toHaveTextContent("Free energy (gas)-8116.568542 Eh")
    expect(solutionValue.closest("div")).toHaveTextContent("Free energy (sol)-8120.818282 Eh")

    view.rerender(<NodeInspector {...props} node={{ ...node, energyTable: { ggasHartree: -8116.568542 } }} />)
    expect(gasValue).toHaveTextContent("-8116.568542 Eh")
    expect(solutionValue).toHaveTextContent("pending")
  })

  it("preloads 3Dmol immediately from structure tab hover and keyboard focus", () => {
    render(
      <InspectorPanel
        canvasTab="structure"
        node={baseNode}
        file={sourceFile()}
        rows={[]}
        files={[sourceFile()]}
        energyDisplayOptions={{ ...defaultEnergyDisplayOptions }}
        onReviewCandidates={vi.fn()}
        onOpenStructure={vi.fn()}
        onEdit2DStructure={vi.fn()}
        onReset2DStructure={vi.fn()}
        onOpenSourceFile={vi.fn()}
      />,
    )

    const open3D = screen.getByRole("button", { name: "Open 3D Structure" })
    fireEvent.mouseEnter(open3D)
    expect(heavyEditorPreloadMocks.preload3Dmol).toHaveBeenCalledTimes(1)

    fireEvent.focus(open3D)
    expect(heavyEditorPreloadMocks.preload3Dmol).toHaveBeenCalledTimes(2)
  })

  it("exposes an adjustable inspector separator for pointer and keyboard resizing", () => {
    const onResizeStep = vi.fn()
    render(
      <InspectorPanel
        node={baseNode}
        file={sourceFile()}
        rows={[]}
        files={[sourceFile()]}
        energyDisplayOptions={{ ...defaultEnergyDisplayOptions }}
        onReviewCandidates={vi.fn()}
        onOpenStructure={vi.fn()}
        onEdit2DStructure={vi.fn()}
        onReset2DStructure={vi.fn()}
        onOpenSourceFile={vi.fn()}
        width={380}
        minWidth={280}
        maxWidth={600}
        onResizePointerDown={vi.fn()}
        onResizeStep={onResizeStep}
      />,
    )

    const separator = screen.getByRole("separator", { name: "Resize inspector" })
    expect(separator).toHaveAttribute("aria-valuenow", "380")
    expect(separator).toHaveAttribute("aria-valuemin", "280")
    expect(separator).toHaveAttribute("aria-valuemax", "600")

    fireEvent.keyDown(separator, { key: "ArrowLeft" })
    expect(onResizeStep).toHaveBeenCalledWith(392)
    fireEvent.keyDown(separator, { key: "ArrowRight" })
    expect(onResizeStep).toHaveBeenCalledWith(368)
    fireEvent.keyDown(separator, { key: "Home" })
    expect(onResizeStep).toHaveBeenCalledWith(280)
    fireEvent.keyDown(separator, { key: "End" })
    expect(onResizeStep).toHaveBeenCalledWith(600)
  })

  it("omits the resize separator when the inspector is collapsed", () => {
    render(
      <InspectorPanel
        collapsed
        node={baseNode}
        file={sourceFile()}
        rows={[]}
        files={[sourceFile()]}
        energyDisplayOptions={{ ...defaultEnergyDisplayOptions }}
        onReviewCandidates={vi.fn()}
        onOpenStructure={vi.fn()}
        onEdit2DStructure={vi.fn()}
        onReset2DStructure={vi.fn()}
        onOpenSourceFile={vi.fn()}
        width={380}
        minWidth={280}
        maxWidth={600}
        onResizePointerDown={vi.fn()}
        onResizeStep={vi.fn()}
      />,
    )

    expect(screen.queryByRole("separator", { name: "Resize inspector" })).not.toBeInTheDocument()
  })

  it("switches among Node, Structure (stacked 2D then 3D), and Source tabs in the unified right sidebar", () => {
    const rows = energyTableRows([baseNode], defaultEnergyDisplayOptions, [])
    render(
      <InspectorPanel
        node={baseNode}
        file={sourceFile()}
        rows={rows}
        files={[sourceFile()]}
        energyDisplayOptions={{ ...defaultEnergyDisplayOptions }}
        onReviewCandidates={vi.fn()}
        onOpenStructure={vi.fn()}
        onEdit2DStructure={vi.fn()}
        onReset2DStructure={vi.fn()}
        onOpenSourceFile={vi.fn()}
        onCollapse={vi.fn()}
      />,
    )

    const nodeTab = screen.getByRole("tab", { name: "Node" })
    const structureTab = screen.getByRole("tab", { name: "Structure" })
    const sourceTab = screen.getByRole("tab", { name: "Source" })

    expect(nodeTab).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("region", { name: "Node summary" })).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Source inspector" })).not.toBeInTheDocument()

    fireEvent.mouseDown(structureTab, { button: 0 })
    expect(structureTab).toHaveAttribute("aria-selected", "true")
    const region2D = screen.getByRole("region", { name: "2D structure" })
    const region3D = screen.getByRole("region", { name: "3D structure" })
    expect(region2D).toBeInTheDocument()
    expect(region3D).toBeInTheDocument()
    expect(region2D.compareDocumentPosition(region3D) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.mouseDown(sourceTab, { button: 0 })
    expect(sourceTab).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("region", { name: "Source summary" })).toBeInTheDocument()
    expect(screen.getByRole("region", { name: "Source inspector" })).toBeInTheDocument()
  })

  it("waits for Ketcher hover intent, cancels on leave, and preloads immediately on focus", () => {
    vi.useFakeTimers()
    const view = render(
      <StructurePreviewDialog
        node={baseNode}
        file={sourceFile()}
        onClose={vi.fn()}
        onEdit2DStructure={vi.fn()}
      />,
    )
    const edit2D = screen.getByRole("button", { name: "Edit 2D structure for TS node" })

    fireEvent.mouseEnter(edit2D)
    vi.advanceTimersByTime(199)
    expect(heavyEditorPreloadMocks.preloadKetcherEditorHost).not.toHaveBeenCalled()

    fireEvent.mouseLeave(edit2D)
    vi.advanceTimersByTime(1)
    expect(heavyEditorPreloadMocks.preloadKetcherEditorHost).not.toHaveBeenCalled()

    fireEvent.mouseEnter(edit2D)
    vi.advanceTimersByTime(200)
    expect(heavyEditorPreloadMocks.preloadKetcherEditorHost).toHaveBeenCalledTimes(1)

    fireEvent.mouseEnter(edit2D)
    fireEvent.focus(edit2D)
    expect(heavyEditorPreloadMocks.preloadKetcherEditorHost).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(200)
    expect(heavyEditorPreloadMocks.preloadKetcherEditorHost).toHaveBeenCalledTimes(2)

    fireEvent.mouseEnter(edit2D)
    view.unmount()
    vi.advanceTimersByTime(200)
    expect(heavyEditorPreloadMocks.preloadKetcherEditorHost).toHaveBeenCalledTimes(2)
  })

  it("contains 3D dialog focus and hands the original opener to the 2D editor", async () => {
    const opener = document.createElement("button")
    opener.textContent = "Open structure preview"
    document.body.append(opener)
    opener.focus()
    const onClose = vi.fn()
    const onEdit2DStructure = vi.fn()
    const directView = render(
      <StructurePreviewDialog
        node={baseNode}
        file={sourceFile()}
        onClose={onClose}
        onEdit2DStructure={onEdit2DStructure}
      />,
    )

    const closeButton = screen.getByRole("button", { name: "Close 3D Structure" })
    const editButton = screen.getByRole("button", { name: "Edit 2D structure for TS node" })
    expect(closeButton).toHaveFocus()
    expect(fireEvent.keyDown(closeButton, { key: "Tab", shiftKey: true })).toBe(false)
    expect(editButton).toHaveFocus()
    expect(fireEvent.keyDown(editButton, { key: "Tab" })).toBe(false)
    expect(closeButton).toHaveFocus()
    expect(fireEvent.keyDown(closeButton, { key: "Escape" })).toBe(false)
    expect(onClose).toHaveBeenCalledTimes(1)

    directView.unmount()
    await waitFor(() => expect(opener).toHaveFocus())

    opener.focus()
    const handoffView = render(
      <StructurePreviewDialog
        node={baseNode}
        file={sourceFile()}
        onClose={vi.fn()}
        onEdit2DStructure={onEdit2DStructure}
      />,
    )
    const handoffButton = screen.getByRole("button", { name: "Edit 2D structure for TS node" })
    handoffButton.focus()
    fireEvent.click(handoffButton)

    expect(onEdit2DStructure).toHaveBeenLastCalledWith(baseNode.id, opener)
    handoffView.unmount()
    expect(opener).not.toHaveFocus()
    opener.remove()
  })

  it("shows source details in the Source tab when a file is selected and no node is selected", () => {
    const onReviewCandidates = vi.fn()
    const file = sourceFile(sourceParseResult([
      candidate,
      { ...candidate, candidateId: "candidate-b", objectIndex: 1, label: "Product candidate" },
    ]))

    render(
      <InspectorPanel
        canvasTab="source"
        node={null}
        file={file}
        rows={[]}
        files={[file]}
        energyDisplayOptions={{ ...defaultEnergyDisplayOptions }}
        onReviewCandidates={onReviewCandidates}
        onOpenStructure={vi.fn()}
        onEdit2DStructure={vi.fn()}
        onReset2DStructure={vi.fn()}
        onOpenSourceFile={vi.fn()}
      />,
    )

    expect(screen.getByRole("complementary", { name: "Inspector" })).toBeInTheDocument()
    expect(screen.queryByText("No node selected")).not.toBeInTheDocument()
    expect(screen.getByRole("region", { name: "Source summary" })).toBeInTheDocument()
    expect(screen.getByRole("region", { name: "Source inspector" })).toBeInTheDocument()
    expect(screen.getAllByText("geometry.log")).toHaveLength(2)
    expect(screen.queryByText("gaussian-log-text-preview")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Review candidates" })).toBeInTheDocument()
    expect(onReviewCandidates).not.toHaveBeenCalled()
  })

  it("shows gas and solution source actions for a node in the Source tab", () => {
    const gas = { ...sourceFile(), storedPath: "sources/geometry.log" }
    const solution = solutionSourceFile()
    const onOpenSourceFile = vi.fn()

    expect(sourceFilesForNode(baseNode, [solution, gas])).toEqual([gas, solution])

    render(
      <InspectorPanel
        canvasTab="source"
        node={baseNode}
        file={gas}
        rows={[]}
        files={[solution, gas]}
        energyDisplayOptions={{ ...defaultEnergyDisplayOptions }}
        onReviewCandidates={vi.fn()}
        onOpenStructure={vi.fn()}
        onEdit2DStructure={vi.fn()}
        onReset2DStructure={vi.fn()}
        onOpenSourceFile={onOpenSourceFile}
      />,
    )

    expect(screen.getAllByText("geometry.log").length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText("geometry-sol.log")).toBeInTheDocument()
    const gasButton = screen.getByRole("button", { name: "Open gas source with external app" })
    const solutionButton = screen.getByRole("button", { name: "Open sol source with external app" })
    fireEvent.click(gasButton)
    fireEvent.click(solutionButton)
    expect(onOpenSourceFile).toHaveBeenNthCalledWith(1, gas.id)
    expect(onOpenSourceFile).toHaveBeenNthCalledWith(2, solution.id)
  })

  it("keeps candidate review selection keys and display labels stable", () => {
    const entry: CandidateReviewEntry = {
      file: sourceFile(),
      parsed: sourceParseResult(),
      candidate,
    }
    const key = candidateReviewKey(entry)
    const onToggleCandidate = vi.fn()
    const onRegisterSelected = vi.fn()

    render(
      <CandidateReviewSheet
        review={{ id: "review", entries: [entry], selectedKeys: [key] }}
        busy={false}
        onToggleCandidate={onToggleCandidate}
        onClose={vi.fn()}
        onRegisterSelected={onRegisterSelected}
        onRegisterAll={vi.fn()}
      />,
    )

    expect(screen.getByRole("dialog", { name: "Import candidates" })).toBeInTheDocument()
    expect(screen.getByText("TS candidate")).toBeInTheDocument()
    expect(screen.getByText("product / final")).toBeInTheDocument()
    expect(screen.getByText("-100.050000 Eh")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("checkbox", { name: "Select TS candidate" }))
    expect(onToggleCandidate).toHaveBeenCalledWith("source-a:candidate-a")

    fireEvent.click(screen.getByRole("button", { name: "Register selected" }))
    expect(onRegisterSelected).toHaveBeenCalled()
  })

  it("contains candidate review focus and moves it off actions that become disabled", () => {
    const entry: CandidateReviewEntry = {
      file: sourceFile(),
      parsed: sourceParseResult(),
      candidate,
    }
    const key = candidateReviewKey(entry)
    const onClose = vi.fn()
    const view = render(
      <CandidateReviewSheet
        review={{ id: "review-focus", entries: [entry], selectedKeys: [key] }}
        busy={false}
        onToggleCandidate={vi.fn()}
        onClose={onClose}
        onRegisterSelected={vi.fn()}
        onRegisterAll={vi.fn()}
      />,
    )

    const closeButton = screen.getByRole("button", { name: "Close import candidates" })
    const registerAllButton = screen.getByRole("button", { name: "Register all" })
    const registerSelectedButton = screen.getByRole("button", { name: "Register selected" })
    expect(closeButton).toHaveFocus()

    expect(fireEvent.keyDown(closeButton, { key: "Tab", shiftKey: true })).toBe(false)
    expect(registerAllButton).toHaveFocus()
    expect(fireEvent.keyDown(registerAllButton, { key: "Tab" })).toBe(false)
    expect(closeButton).toHaveFocus()

    registerSelectedButton.focus()
    view.rerender(
      <CandidateReviewSheet
        review={{ id: "review-focus", entries: [entry], selectedKeys: [key] }}
        busy
        onToggleCandidate={vi.fn()}
        onClose={onClose}
        onRegisterSelected={vi.fn()}
        onRegisterAll={vi.fn()}
      />,
    )
    expect(closeButton).toHaveFocus()
    expect(fireEvent.keyDown(closeButton, { key: "Escape" })).toBe(false)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("resolves source files and renders structure coordinate summaries", () => {
    const file = sourceFile()
    expect(sourceFileForNode(baseNode, [file])).toBe(file)
    expect(nodeKindFromCandidate(candidate, "intermediate")).toBe("product")

    render(
      <StructurePreviewDialog
        node={baseNode}
        file={file}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByRole("dialog", { name: "3D Structure" })).toBeInTheDocument()
    expect(screen.getByText("TS node")).toBeInTheDocument()
    expect(screen.queryByText("C, H, O")).not.toBeInTheDocument()
    expect(screen.queryByText("geometry.log")).not.toBeInTheDocument()
    expect(screen.getByRole("img", { name: "3Dmol ball-and-stick model with 3 atoms" })).toBeInTheDocument()
    expect(screen.queryByText("3Dmol.js")).not.toBeInTheDocument()
    expect(screen.queryByText("全屏打开")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Open 3D structure fullscreen" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Play vibration" })).toBeInTheDocument()
  })

  it("hydrates and plays the first vibration mode from a single click", async () => {
    const vibrationAtoms = candidate.coordinatePreview?.atoms ?? []
    const firstModeMetadata = {
      modeId: "mode-1-real-120.00",
      modeIndex: 0,
      frequencyCm1: 120,
      kind: "real" as const,
      source: "cclib" as const,
      displacements: [],
    }
    const secondModeWithDisplacements = {
      modeId: "mode-2-imaginary-300.00",
      modeIndex: 1,
      frequencyCm1: -300,
      kind: "imaginary" as const,
      source: "cclib" as const,
      displacements: vibrationAtoms.map((_atom, atomIndex) => ({ atomIndex, dx: 0, dy: 0.1, dz: 0 })),
    }
    const metadataCandidate: ParseCandidate = {
      ...candidate,
      coordinatePreview: {
        ...candidate.coordinatePreview!,
        vibrationModes: [firstModeMetadata, secondModeWithDisplacements],
      },
    }
    const hydratedCandidate: ParseCandidate = {
      ...metadataCandidate,
      coordinatePreview: {
        ...metadataCandidate.coordinatePreview!,
        vibrationModes: [{
          ...firstModeMetadata,
          displacements: vibrationAtoms.map((_atom, atomIndex) => ({ atomIndex, dx: 0.1, dy: 0, dz: 0 })),
        }, secondModeWithDisplacements],
      },
    }
    const onHydrateSourceParse = vi.fn().mockResolvedValue(sourceParseResult([hydratedCandidate]))

    render(
      <StructurePreviewDialog
        node={baseNode}
        file={sourceFile(sourceParseResult([metadataCandidate]))}
        onClose={vi.fn()}
        onHydrateSourceParse={onHydrateSourceParse}
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: "Play vibration" }))

    await waitFor(() => expect(onHydrateSourceParse).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole("button", { name: "Pause vibration" })).toBeInTheDocument())
  })

  it("uses disabled icons instead of visible copy for missing structure previews", () => {
    render(
      <StructurePreviewDialog
        node={{ ...baseNode, sourceFileId: undefined, sourceCandidateId: undefined }}
        file={null}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByRole("img", { name: "TS node 2D unavailable" })).toBeInTheDocument()
    expect(screen.getByRole("img", { name: "Coordinate preview unavailable" })).toBeInTheDocument()
    expect(screen.queryByText("2D unavailable")).not.toBeInTheDocument()
    expect(screen.queryByText("No 3D coordinates in this source")).not.toBeInTheDocument()
    expect(screen.queryByText("Import coordinate blocks to preview the structure.")).not.toBeInTheDocument()
  })
})
