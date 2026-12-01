import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { App } from "./App"
import type { DesktopEngineStatus } from "./desktopRuntime"
import { createStoredProject } from "./projectStorage"

vi.mock("./browserEngine", async (original) => ({
  ...await original<typeof import("./browserEngine")>(),
  getBrowserEngineStatus: vi.fn(async () => ({ ok: true, data: { status: "ready", capabilities: [] } })),
}))
vi.mock("./projectStorage", async original => ({
  ...await original<typeof import("./projectStorage")>(),
  createStoredProject: vi.fn(async () => {}),
}))

afterEach(() => Reflect.deleteProperty(window, "rxncanvasDesktop"))

describe("first launch", () => {
  it("opens the workspace only after the local engine is ready", async () => {
    let finishStartup!: (status: DesktopEngineStatus) => void
    Object.defineProperty(window, "rxncanvasDesktop", { configurable: true, value: {
      platform: "darwin",
      getEngineStatus: () => new Promise<DesktopEngineStatus>((resolve) => { finishStartup = resolve }),
      getStartupProjectContent: async () => ({ canceled: true }),
    } })
    render(<App />)
    await act(async () => {})
    expect(screen.getByText("Opening RxnCanvas")).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Welcome to RxnCanvas" })).not.toBeInTheDocument()
    expect(screen.queryByText("Starting parser…")).not.toBeInTheDocument()
    await act(async () => finishStartup({ ok: true, data: { status: "ready", engineVersion: "test", capabilities: [] } }))
    expect(screen.getByRole("heading", { name: "Welcome to RxnCanvas" })).toBeInTheDocument()
    expect(screen.queryByText("Opening RxnCanvas")).not.toBeInTheDocument()
  })

  it("offers a retry when startup fails without exposing an unusable workspace", async () => {
    const getEngineStatus = vi.fn()
      .mockResolvedValueOnce({ ok: false, error: { code: "engine_unavailable", message: "Test startup failure" } })
      .mockResolvedValue({ ok: true, data: { status: "ready", capabilities: [] } })
    Object.defineProperty(window, "rxncanvasDesktop", { configurable: true, value: {
      platform: "darwin", getEngineStatus,
      getStartupProjectContent: async () => ({ canceled: true }),
    } })
    render(<App />)
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't open RxnCanvas")
    expect(screen.queryByRole("heading", { name: "Welcome to RxnCanvas" })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("heading", { name: "Welcome to RxnCanvas" })).toBeInTheDocument()
    expect(getEngineStatus).toHaveBeenCalledTimes(2)
  })

  it("starts with guidance and no projects, files, or nodes", () => {
    const { container } = render(<App />)
    expect(screen.getByRole("heading", { name: "Welcome to RxnCanvas" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "New project" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Open project" })).toBeInTheDocument()
    expect(container.querySelectorAll("[data-flow-node-id], .project-rail-item, .project-file-card")).toHaveLength(0)
    expect(screen.queryByRole("toolbar", { name: "Canvas commands" })).not.toBeInTheDocument()
    expect(screen.queryByText("Diels-Alder Study")).not.toBeInTheDocument()
    expect(screen.queryByText("gaussian.log")).not.toBeInTheDocument()
  })

  it("creates a named empty project and returns to the guidance after removing it", async () => {
    render(<App />)
    fireEvent.click(screen.getByRole("button", { name: "New project" }))
    const form = screen.getByRole("form", { name: "Create project" })
    fireEvent.change(within(form).getByLabelText("Project name"), { target: { value: "Catalyst study" } })
    fireEvent.click(within(form).getByRole("button", { name: "Create project" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "Catalyst study empty" })).toBeInTheDocument())
    expect(screen.queryByRole("heading", { name: "Welcome to RxnCanvas" })).not.toBeInTheDocument()
    expect(screen.getByText("No nodes in this project")).toBeInTheDocument()

    fireEvent.pointerDown(screen.getByRole("button", { name: "Project actions for Catalyst study" }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove from sidebar" }))
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove from sidebar" }))
    fireEvent.click(await screen.findByRole("button", { name: "Don’t Save" }))
    expect(await screen.findByRole("heading", { name: "Welcome to RxnCanvas" })).toBeInTheDocument()
    expect(document.querySelectorAll(".project-rail-item")).toHaveLength(0)
  })

  it("does not import, export, or autosave before a project is created", async () => {
    vi.useFakeTimers()
    const autosaveProjectPackage = vi.fn()
    const chooseFiles = vi.fn()
    const menuImport = vi.fn()
    const menuExport = vi.fn()
    Object.defineProperty(window, "rxncanvasDesktop", { configurable: true, value: {
      platform: "darwin", autosaveProjectPackage, chooseFiles,
      onMenuImportFiles: (handler: () => void) => { menuImport.mockImplementation(handler) },
      onMenuExport: (handler: () => void) => { menuExport.mockImplementation(handler) },
    } })
    try {
      render(<App />)
      expect(screen.getByRole("button", { name: "Import files" })).toBeDisabled()
      expect(screen.queryByRole("button", { name: "Export" })).not.toBeInTheDocument()
      act(() => menuImport())
      await act(async () => menuExport("png"))
      await act(async () => vi.advanceTimersByTimeAsync(1000))
      expect(screen.queryByRole("region", { name: "Export panel" })).not.toBeInTheDocument()
      fireEvent.keyDown(window, { key: "k", metaKey: true })
      expect(within(screen.getByRole("dialog", { name: "Command palette" })).queryByRole("button", { name: /Export/ })).not.toBeInTheDocument()
      expect(chooseFiles).not.toHaveBeenCalled()
      expect(autosaveProjectPackage).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it("can move the toolbar immediately after creating the first project", async () => {
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("floating-toolbar")
        ? new DOMRect(300, 10, 600, 50)
        : new DOMRect(0, 0, 1200, 800)
    })
    try {
      render(<App />)
      fireEvent.click(screen.getByRole("button", { name: "New project" }))
      fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "Toolbar study" } })
      fireEvent.click(screen.getByRole("button", { name: "Create project" }))
      const handle = await screen.findByRole("button", { name: "Move toolbar" })
      fireEvent(handle, new MouseEvent("pointerdown", { bubbles: true, clientX: 310, clientY: 20 }))
      fireEvent(window, new MouseEvent("pointermove", { clientX: 410, clientY: 170 }))
      fireEvent(window, new MouseEvent("pointerup"))
      expect(screen.getByRole("toolbar", { name: "Canvas commands" }).style.getPropertyValue("--rxncanvas-toolbar-top")).toBe("160px")
    } finally {
      rect.mockRestore()
    }
  })

  it("creates an unsaved project after a cancelled Open dialog", async () => {
    vi.mocked(createStoredProject).mockClear()
    const openProjectPackage = vi.fn().mockResolvedValue({ canceled: true })
    Object.defineProperty(window, "rxncanvasDesktop", { configurable: true, value: {
      platform: "darwin", openProjectPackage,
    } })
    render(<App />)
    fireEvent.click(screen.getByRole("button", { name: "Open project" }))
    await waitFor(() => expect(openProjectPackage).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole("button", { name: "New project" }))
    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "Canceled study" } })
    fireEvent.click(screen.getByRole("button", { name: "Create project" }))
    await waitFor(() => expect(createStoredProject).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole("heading", { name: "Welcome to RxnCanvas" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Save project" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Export" })).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    expect(within(screen.getByRole("dialog", { name: "Command palette" })).getByRole("button", { name: /Save Project⌘S$/ })).toBeEnabled()
  })
})
