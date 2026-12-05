import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { WorkbenchToolbar } from "./WorkbenchToolbar"
import { defaultEnergyDisplayOptions } from "./energyDisplay"

function renderToolbar(onEnergySourceChange = vi.fn(), overrides: Partial<Parameters<typeof WorkbenchToolbar>[0]> = {}) {
  return render(
    <WorkbenchToolbar
      tool="select"
      viewMode="canvas"
      onSetTool={vi.fn()}
      onSetViewMode={vi.fn()}
      energySource={defaultEnergyDisplayOptions.energySource}
      onEnergySourceChange={onEnergySourceChange}
      canUndo={false}
      canRedo={false}
      onUndo={vi.fn()}
      onRedo={vi.fn()}
      onAutoLayout={vi.fn()}
      maximized={false}
      canToggleMaximize={true}
      onToggleMaximize={vi.fn()}
      onInsertImage={vi.fn()}
      placement={{ mode: "floating", x: 100, y: 10 }}
      onDragStart={vi.fn()}
      {...overrides}
    />,
  )
}

describe("WorkbenchToolbar tooltips and controls", () => {
  afterEach(() => vi.useRealTimers())

  it("shows a hover tooltip for toolbar buttons, including disabled actions", () => {
    vi.useFakeTimers()
    renderToolbar()
    const toolbar = screen.getByRole("toolbar", { name: "Canvas commands" })
    const controls = within(toolbar).getAllByRole("button")
    for (const control of controls) {
      fireEvent.pointerMove(control, { pointerType: "mouse" })
      act(() => vi.advanceTimersByTime(300))
      expect(screen.getByRole("tooltip")).not.toBeEmptyDOMElement()
      expect(toolbar).not.toContainElement(screen.getByRole("tooltip"))
      fireEvent.pointerLeave(control.closest("[data-state]") ?? control)
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    }
  })

  it("labels both native energy options with their phase and updates the source", () => {
    const onEnergyChange = vi.fn()
    renderToolbar(onEnergyChange)
    const toolbar = screen.getByRole("toolbar", { name: "Canvas commands" })
    const select = within(toolbar).getByRole("combobox", { name: "Energy" })
    expect(select).toHaveDisplayValue("ΔGsol")
    expect(within(select).getAllByRole("option").map(option => option.textContent)).toEqual(["ΔEgas", "ΔGsol"])
    fireEvent.change(select, { target: { value: "gas" } })
    expect(onEnergyChange).toHaveBeenCalledWith("gas")
  })

  it("supports keyboard focus and scrolling, and dismisses hints on Escape and activation", () => {
    vi.useFakeTimers()
    renderToolbar()
    const button = screen.getByRole("button", { name: "Select tool" })
    fireEvent.focus(button)
    act(() => vi.advanceTimersByTime(300))
    expect(screen.getByRole("tooltip")).toHaveTextContent("Select tool")
    expect(button).toHaveAttribute("aria-describedby", screen.getByRole("tooltip").id)
    fireEvent.scroll(screen.getByRole("toolbar", { name: "Canvas commands" }))
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    fireEvent.pointerMove(button, { pointerType: "mouse" })
    act(() => vi.advanceTimersByTime(300))
    fireEvent.keyDown(button, { key: "Escape" })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    expect(button).not.toHaveAttribute("aria-describedby")

    fireEvent.pointerLeave(button)
    fireEvent.pointerMove(button, { pointerType: "mouse" })
    act(() => vi.advanceTimersByTime(300))
    fireEvent.pointerDown(button)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("omits Auto layout in comparison mode, narrows the drag handle, and reflects maximize state", () => {
    const onToggleMaximize = vi.fn()
    const { rerender } = renderToolbar(vi.fn(), {
      viewMode: "comparison",
      showAutoLayout: false,
      maximized: false,
      onToggleMaximize,
    })
    const toolbar = screen.getByRole("toolbar", { name: "Canvas commands" })
    expect(within(toolbar).queryByRole("button", { name: "Auto layout" })).not.toBeInTheDocument()
    const handle = within(toolbar).getByRole("button", { name: "Move toolbar" })
    expect(handle.className).toContain("w-[18px]")
    const maxButton = within(toolbar).getByRole("button", { name: "Maximize workspace" })
    expect(maxButton).toHaveAttribute("aria-pressed", "false")
    expect(maxButton).toHaveAttribute("aria-keyshortcuts", "M")
    fireEvent.click(maxButton)
    expect(onToggleMaximize).toHaveBeenCalledOnce()

    rerender(
      <WorkbenchToolbar
        tool="select"
        viewMode="comparison"
        onSetTool={vi.fn()}
        onSetViewMode={vi.fn()}
        energySource={defaultEnergyDisplayOptions.energySource}
        onEnergySourceChange={vi.fn()}
        canUndo={false}
        canRedo={false}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        showAutoLayout={false}
        maximized={true}
        canToggleMaximize={true}
        onToggleMaximize={onToggleMaximize}
        onInsertImage={vi.fn()}
        placement={{ mode: "floating", x: 100, y: 10 }}
        onDragStart={vi.fn()}
      />,
    )
    const restoreButton = within(toolbar).getByRole("button", { name: "Restore workspace layout" })
    expect(restoreButton).toHaveAttribute("aria-pressed", "true")
  })
})
