import { fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { SourceFile } from "../domain/projectPackages"
import type { SourceParseResult } from "../domain/sourceParseTypes"
import { ProjectRail } from "./ProjectRail"

function sourceFile(id: string, name: string, parse?: SourceParseResult): SourceFile {
  return {
    id,
    name,
    kind: "Gaussian",
    size: 1024,
    status: parse?.parsed === false ? "staged" : "parsed",
    preview: "",
    parse,
  }
}

function parsedSource(label: string): SourceParseResult {
  return {
    label,
    sourceKind: "Gaussian",
    formula: "H2",
    kind: "intermediate",
    method: "wB97X-D",
    solvent: "unassigned",
    energyGas: -1,
    energySolution: null,
    energyUnit: "hartree",
    parsed: true,
    parserId: "gaussian-output-cclib+rxncanvas-text-full-file",
    parserVersion: "1",
    objectCount: 1,
    warnings: [],
    candidates: [],
    coordinatePreview: null,
    parseScope: "full-file",
    confidence: "high",
    terminationStatus: "normal",
    terminationLabel: "normal",
    jobCpuTime: null,
    elapsedTime: null,
  }
}

function failedSource(label: string): SourceParseResult {
  return {
    ...parsedSource(label),
    parsed: false,
    parserId: null,
    objectCount: 0,
    warnings: [{
      code: "parse_failed",
      message: "Parser failed.",
      target: `${label}.log`,
    }],
  }
}

function deferredSource(label: string): SourceParseResult {
  return {
    ...failedSource(label),
    warnings: [{
      code: "parse_deferred",
      message: "Waiting for parser.",
      target: `${label}.log`,
    }],
  }
}

function renderRail(files: SourceFile[]) {
  return render(
    <ProjectRail
      projects={[{ id: "p1", label: "Ir", meta: "open" }]}
      activeProjectId="p1"
      files={files}
      selectedFileIds={[]}
      onCreateProject={vi.fn()}
      onOpenProject={vi.fn()}
      onDeleteProject={vi.fn()}
      onOpenProjectPackage={vi.fn()}
      onImportFiles={vi.fn()}
      onDropProjectFiles={vi.fn()}
      onSelectFile={vi.fn()}
      onDeleteFiles={vi.fn()}
      onOpenSettings={vi.fn()}
    />,
  )
}

function fileButtons() {
  const filesSection = screen.getByText("Files").closest(".rail-section") as HTMLElement
  return Array.from(filesSection.querySelectorAll(".project-file-main"))
    .map((button) => button.getAttribute("aria-label")?.split(",")[0])
}

beforeEach(() => {
  const values = new Map<string, string>()
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      clear: () => values.clear(),
    },
  })
})

describe("ProjectRail", () => {
  it("filters, searches, and sorts the compact source browser", () => {
    renderRail([
      sourceFile("beta-gas", "Beta.log", parsedSource("Beta")),
      sourceFile("beta-sol", "Beta-sol.log", parsedSource("Beta-sol")),
      sourceFile("alpha", "Alpha.log", parsedSource("Alpha")),
      sourceFile("failed", "Failed.log", failedSource("Failed")),
      sourceFile("queued", "Queued.log", deferredSource("Queued")),
    ])

    expect(screen.queryByRole("searchbox", { name: "Search files" })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Search files" }))
    expect(screen.getByRole("searchbox", { name: "Search files" })).toBeInTheDocument()
    expect(fileButtons()).toEqual([
      "Beta Gaussian",
      "Alpha.log Gaussian",
      "Failed.log Gaussian",
      "Queued.log Gaussian",
    ])

    fireEvent.change(screen.getByRole("searchbox", { name: "Search files" }), { target: { value: "beta" } })
    expect(fileButtons()).toEqual(["Beta Gaussian"])

    fireEvent.change(screen.getByRole("searchbox", { name: "Search files" }), { target: { value: "" } })
    fireEvent.pointerDown(screen.getByRole("button", { name: "Filter files" }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Missing pair 1" }))
    expect(fileButtons()).toEqual(["Alpha.log Gaussian"])

    fireEvent.pointerDown(screen.getByRole("button", { name: "Filter files" }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Parse errors 1" }))
    expect(fileButtons()).toEqual(["Failed.log Gaussian"])

    fireEvent.pointerDown(screen.getByRole("button", { name: "Filter files" }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole("menuitemradio", { name: "All files 4" }))
    fireEvent.pointerDown(screen.getByRole("button", { name: "Sort files" }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole("menuitemradio", { name: "File name" }))
    expect(fileButtons()).toEqual([
      "Alpha.log Gaussian",
      "Beta Gaussian",
      "Failed.log Gaussian",
      "Queued.log Gaussian",
    ])
  })

  it("shows status counts in the dedicated filter menu", () => {
    renderRail([
      sourceFile("beta-gas", "Beta.log", parsedSource("Beta")),
      sourceFile("beta-sol", "Beta-sol.log", parsedSource("Beta-sol")),
      sourceFile("alpha", "Alpha.log", parsedSource("Alpha")),
      sourceFile("failed", "Failed.log", failedSource("Failed")),
      sourceFile("queued", "Queued.log", deferredSource("Queued")),
    ])

    fireEvent.pointerDown(screen.getByRole("button", { name: "Filter files" }), { button: 0, ctrlKey: false })
    const menu = screen.getByRole("menu", { name: "Filter files" })
    expect(within(menu).getByRole("menuitemradio", { name: "Ready 1" })).toBeInTheDocument()
    expect(within(menu).getByRole("menuitemradio", { name: "Missing pair 1" })).toBeInTheDocument()
    expect(within(menu).getByRole("menuitemradio", { name: "Parsing 1" })).toBeInTheDocument()
    expect(within(menu).getByRole("menuitemradio", { name: "Parse errors 1" })).toBeInTheDocument()

    fireEvent.click(within(menu).getByRole("menuitemradio", { name: "Ready 1" }))
    expect(fileButtons()).toEqual(["Beta Gaussian"])

    fireEvent.pointerDown(screen.getByRole("button", { name: "Filter files" }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Ready 1" }))
    expect(fileButtons()).toEqual([
      "Beta Gaussian",
      "Alpha.log Gaussian",
      "Failed.log Gaussian",
      "Queued.log Gaussian",
    ])
  })

  it.each([
    { phase: "gas", unavailable: "unparsed" },
    { phase: "gas", unavailable: "outdated" },
    { phase: "solvation", unavailable: "unparsed" },
    { phase: "solvation", unavailable: "outdated" },
  ] as const)("flags an $unavailable paired $phase log instead of marking it ready", ({ phase, unavailable }) => {
    const gas = sourceFile("gas", "TS1.log", parsedSource("TS1"))
    const solution = sourceFile("solution", "TS1-sol.log", parsedSource("TS1-sol"))
    const counterpart = phase === "gas" ? gas : solution
    if (unavailable === "unparsed") {
      counterpart.status = "staged"
      counterpart.parse = undefined
    } else {
      counterpart.checksum = "current-content"
      counterpart.parseChecksum = "previous-content"
    }
    renderRail([gas, solution])

    const issue = `Paired ${phase} log is not parsed or is out of date`
    const fileRow = screen.getByRole("button", { name: `TS1 Gaussian, ${issue}` })
    expect(fileRow).toHaveAttribute("title", issue)

    fireEvent.pointerDown(screen.getByRole("button", { name: "Filter files" }), { button: 0, ctrlKey: false })
    const menu = screen.getByRole("menu", { name: "Filter files" })
    expect(within(menu).getByRole("menuitemradio", { name: "Ready 0" })).toBeInTheDocument()
    fireEvent.click(within(menu).getByRole("menuitemradio", { name: "Missing pair 1" }))
    expect(fileButtons()).toEqual(["TS1 Gaussian"])
  })

  it("keeps the import action available inside the source browser header", () => {
    const onImportFiles = vi.fn()
    render(
      <ProjectRail
        projects={[{ id: "p1", label: "Ir", meta: "open" }]}
        activeProjectId="p1"
        files={[]}
        selectedFileIds={[]}
        onCreateProject={vi.fn()}
        onOpenProject={vi.fn()}
        onDeleteProject={vi.fn()}
        onOpenProjectPackage={vi.fn()}
        onImportFiles={onImportFiles}
        onDropProjectFiles={vi.fn()}
        onSelectFile={vi.fn()}
        onDeleteFiles={vi.fn()}
      />,
    )

    const filesSection = screen.getByText("Files").closest(".rail-section") as HTMLElement
    fireEvent.click(within(filesSection).getByRole("button", { name: "Import files" }))
    expect(onImportFiles).toHaveBeenCalledWith("p1")
  })

  it("only enables native file dragging while a pointer drag is armed", () => {
    renderRail([
      sourceFile("file-0", "File-0.log", parsedSource("File-0")),
      sourceFile("file-0-sol", "File-0-sol.log", parsedSource("File-0-sol")),
    ])

    const firstFile = screen.getByRole("button", { name: /^File-0 Gaussian/ })
    const fileCard = firstFile.closest(".project-file-card") as HTMLDivElement
    const dataTransfer = {
      effectAllowed: "none",
      setData: vi.fn(),
      setDragImage: vi.fn(),
    }

    expect(fileCard.draggable).toBe(false)
    fireEvent.pointerDown(fileCard, { button: 0 })
    expect(fileCard.draggable).toBe(true)
    fireEvent.pointerUp(fileCard, { button: 0 })
    expect(fileCard.draggable).toBe(false)

    fireEvent.pointerDown(fileCard, { button: 0 })
    fireEvent.dragStart(fileCard, { dataTransfer })
    fireEvent.pointerUp(fileCard, { button: 0 })
    expect(fileCard.draggable).toBe(true)
    expect(document.querySelector(".project-file-drag-ghost-label")?.textContent).toBe("File-0")
    expect(document.querySelector(".project-file-drag-ghost")?.parentElement).toBe(document.body)
    fireEvent.dragEnd(fileCard, { dataTransfer })
    expect(fileCard.draggable).toBe(false)
    expect(dataTransfer.setData).toHaveBeenCalled()
    expect(dataTransfer.setDragImage).toHaveBeenCalledWith(
      expect.objectContaining({ className: "project-file-drag-ghost" }),
      18,
      18,
    )
    expect(document.querySelector(".project-file-drag-ghost")).toBeNull()
  })

  it("adjusts and persists the Projects and Files panel split", () => {
    renderRail([sourceFile("file-0", "File-0.log", parsedSource("File-0"))])

    const rail = screen.getByLabelText("Project rail")
    const separator = screen.getByRole("separator", { name: "Resize Projects and Files panels" })

    expect(separator).toHaveAttribute("aria-valuenow", "35")
    expect(rail.style.getPropertyValue("--rxncanvas-project-region-share")).toBe("35%")

    fireEvent.keyDown(separator, { key: "ArrowDown" })
    expect(separator).toHaveAttribute("aria-valuenow", "39")
    expect(rail.style.getPropertyValue("--rxncanvas-project-region-share")).toBe("39%")
    expect(window.localStorage.getItem("rxncanvas-project-rail-project-share")).toBe("0.39")

    fireEvent.keyDown(separator, { key: "Home" })
    expect(separator).toHaveAttribute("aria-valuenow", "18")

    fireEvent.keyDown(separator, { key: "End" })
    expect(separator).toHaveAttribute("aria-valuenow", "72")

    fireEvent.doubleClick(separator)
    expect(separator).toHaveAttribute("aria-valuenow", "35")
  })

  it("toggles active project canvas list on repeat clicks without switching canvas or collapsing from action buttons", () => {
    const onOpenProject = vi.fn()
    const onSelectCanvas = vi.fn()
    const onDeleteProject = vi.fn()
    const onDeleteCanvas = vi.fn()

    const { rerender } = render(
      <ProjectRail
        projects={[
          { id: "p1", label: "Ir Study", meta: "open" },
          { id: "p2", label: "Ni Study", meta: "open" },
        ]}
        activeProjectId="p1"
        files={[]}
        selectedFileIds={[]}
        canvases={[
          { id: "c1", label: "Canvas 1", snapshot: null },
          { id: "c2", label: "Canvas 2", snapshot: null },
        ]}
        activeCanvasId="c1"
        onCreateProject={vi.fn()}
        onOpenProject={onOpenProject}
        onDeleteProject={onDeleteProject}
        onOpenProjectPackage={vi.fn()}
        onImportFiles={vi.fn()}
        onDropProjectFiles={vi.fn()}
        onSelectFile={vi.fn()}
        onDeleteFiles={vi.fn()}
        onSelectCanvas={onSelectCanvas}
        onDeleteCanvas={onDeleteCanvas}
      />,
    )

    const activeProjectButton = screen.getByRole("button", { name: "Ir Study open" })
    const collapseContainer = document.querySelector(".project-canvas-collapse") as HTMLElement
    expect(activeProjectButton).toHaveAttribute("aria-expanded", "true")
    expect(collapseContainer).toHaveAttribute("data-expanded", "true")

    // Clicking the more menu button on the active project must NOT collapse the canvas list
    const projectActions = screen.getByRole("button", { name: "Project actions for Ir Study" })
    fireEvent.pointerDown(projectActions, { button: 0, ctrlKey: false })
    fireEvent.click(projectActions)
    expect(activeProjectButton).toHaveAttribute("aria-expanded", "true")
    expect(collapseContainer).toHaveAttribute("data-expanded", "true")
    expect(onOpenProject).not.toHaveBeenCalled()

    // Repeat-clicking the active project collapses its canvas list without affecting the current canvas
    fireEvent.click(activeProjectButton)
    expect(activeProjectButton).toHaveAttribute("aria-expanded", "false")
    expect(collapseContainer).not.toHaveAttribute("data-expanded")
    expect(collapseContainer).toHaveAttribute("aria-hidden", "true")
    expect(onOpenProject).not.toHaveBeenCalled()
    expect(onSelectCanvas).not.toHaveBeenCalled()

    // Repeat-clicking again expands the canvas list
    fireEvent.click(activeProjectButton)
    expect(activeProjectButton).toHaveAttribute("aria-expanded", "true")
    expect(collapseContainer).toHaveAttribute("data-expanded", "true")

    // Collapse, then switch to p2 and back to p1 -> auto-expands on project switch
    fireEvent.click(activeProjectButton)
    expect(activeProjectButton).toHaveAttribute("aria-expanded", "false")
    fireEvent.click(screen.getByRole("button", { name: "Ni Study open" }))
    expect(onOpenProject).toHaveBeenCalledWith("p2")

    rerender(
      <ProjectRail
        projects={[
          { id: "p1", label: "Ir Study", meta: "open" },
          { id: "p2", label: "Ni Study", meta: "open" },
        ]}
        activeProjectId="p2"
        files={[]}
        selectedFileIds={[]}
        canvases={[{ id: "c3", label: "Canvas 3", snapshot: null }]}
        activeCanvasId="c3"
        onCreateProject={vi.fn()}
        onOpenProject={onOpenProject}
        onDeleteProject={onDeleteProject}
        onOpenProjectPackage={vi.fn()}
        onImportFiles={vi.fn()}
        onDropProjectFiles={vi.fn()}
        onSelectFile={vi.fn()}
        onDeleteFiles={vi.fn()}
        onSelectCanvas={onSelectCanvas}
        onDeleteCanvas={onDeleteCanvas}
      />,
    )
    rerender(
      <ProjectRail
        projects={[
          { id: "p1", label: "Ir Study", meta: "open" },
          { id: "p2", label: "Ni Study", meta: "open" },
        ]}
        activeProjectId="p1"
        files={[]}
        selectedFileIds={[]}
        canvases={[
          { id: "c1", label: "Canvas 1", snapshot: null },
          { id: "c2", label: "Canvas 2", snapshot: null },
        ]}
        activeCanvasId="c1"
        onCreateProject={vi.fn()}
        onOpenProject={onOpenProject}
        onDeleteProject={onDeleteProject}
        onOpenProjectPackage={vi.fn()}
        onImportFiles={vi.fn()}
        onDropProjectFiles={vi.fn()}
        onSelectFile={vi.fn()}
        onDeleteFiles={vi.fn()}
        onSelectCanvas={onSelectCanvas}
        onDeleteCanvas={onDeleteCanvas}
      />,
    )
    expect(screen.getByRole("button", { name: "Ir Study open" })).toHaveAttribute("aria-expanded", "true")
  })

  it("opens right-click context menus and confirmation dialogs for Delete project and Delete canvas", () => {
    const onDeleteProject = vi.fn()
    const onDeleteCanvas = vi.fn()

    render(
      <ProjectRail
        projects={[{ id: "p1", label: "Ir Study", meta: "open" }]}
        activeProjectId="p1"
        files={[]}
        selectedFileIds={[]}
        canvases={[
          { id: "c1", label: "Main pathway", snapshot: null },
          { id: "c2", label: "Side pathway", snapshot: null },
        ]}
        activeCanvasId="c1"
        onCreateProject={vi.fn()}
        onOpenProject={vi.fn()}
        onDeleteProject={onDeleteProject}
        onOpenProjectPackage={vi.fn()}
        onImportFiles={vi.fn()}
        onDropProjectFiles={vi.fn()}
        onSelectFile={vi.fn()}
        onDeleteFiles={vi.fn()}
        onDeleteCanvas={onDeleteCanvas}
      />,
    )

    // Project right-click -> Delete project -> Cancel -> Confirm
    const projectItem = screen.getByRole("button", { name: "Ir Study open" }).closest(".project-rail-item") as HTMLElement
    fireEvent.contextMenu(projectItem, { clientX: 120, clientY: 160 })
    const projectMenu = screen.getByRole("menu", { name: "Project actions for Ir Study" })
    fireEvent.click(within(projectMenu).getByRole("menuitem", { name: "Delete project" }))

    const projectDialog = screen.getByRole("alertdialog", { name: "Delete project “Ir Study”?" })
    expect(projectDialog).toHaveTextContent("Original calculation files and saved .rxncanvas documents on disk are not deleted.")
    fireEvent.click(within(projectDialog).getByRole("button", { name: "Cancel" }))
    expect(onDeleteProject).not.toHaveBeenCalled()

    // Canvas right-click -> Delete canvas -> Confirm
    const canvasItem = screen.getByRole("button", { name: "Side pathway" }).closest(".project-canvas-row-shell") as HTMLElement
    fireEvent.contextMenu(canvasItem, { clientX: 130, clientY: 210 })
    const canvasMenu = screen.getByRole("menu", { name: "Actions for Side pathway" })
    fireEvent.click(within(canvasMenu).getByRole("menuitem", { name: "Delete canvas" }))

    const canvasDialog = screen.getByRole("alertdialog", { name: "Delete canvas “Side pathway”?" })
    expect(canvasDialog).toHaveTextContent("Permanently deletes this canvas and its graph layout from “Ir Study”.")
    expect(canvasDialog).toHaveTextContent("Imported source files in the project and saved files on disk are not deleted.")
    fireEvent.click(within(canvasDialog).getByRole("button", { name: "Delete canvas" }))
    expect(onDeleteCanvas).toHaveBeenCalledWith("c2")
  })
})
