import { StrictMode } from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { ProjectValidationNotice } from "./ProjectValidationNotice"
import type { RxnCanvasDesktopApi } from "./appRuntimeEffects"

const validation = { valid: false, summary: {}, title: "Could not save Study", issues: [{ severity: "error" as const, code: "project_save_failed", message: "The file changed outside this window." }] }
afterEach(() => { delete window.rxncanvasDesktop })

it("shows desktop errors once through the native dialog without a canvas notice", async () => {
  const showProjectNotice = vi.fn(async () => ({ action: "dismiss" as const }))
  window.rxncanvasDesktop = { showProjectNotice } as unknown as RxnCanvasDesktopApi
  const onDismiss = vi.fn()
  const { container, rerender } = render(<StrictMode><ProjectValidationNotice validation={validation} onDismiss={onDismiss} /></StrictMode>)
  await waitFor(() => expect(onDismiss).toHaveBeenCalledWith(validation))
  rerender(<StrictMode><ProjectValidationNotice validation={validation} onDismiss={onDismiss} /></StrictMode>)
  expect(showProjectNotice).toHaveBeenCalledTimes(1)
  expect(showProjectNotice).toHaveBeenCalledWith({ title: validation.title, message: validation.issues[0].message })
  expect(container).toBeEmptyDOMElement()
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
})

it("keeps browser errors outside the canvas layout and lets the user dismiss them", () => {
  const onDismiss = vi.fn()
  const { container } = render(<ProjectValidationNotice validation={validation} onDismiss={onDismiss} />)
  expect(container).toBeEmptyDOMElement()
  expect(screen.getByRole("alert")).toHaveTextContent("Could not save Study")
  expect(screen.queryByText("Project needs repair")).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Dismiss project notice" }))
  expect(onDismiss).toHaveBeenCalledWith(validation)
})

it("does not repeat a background load error while editing the same project", async () => {
  const showProjectNotice = vi.fn(async () => ({ action: "dismiss" as const }))
  window.rxncanvasDesktop = { showProjectNotice } as unknown as RxnCanvasDesktopApi
  const onDismiss = vi.fn()
  const failure = { ...validation, issues: [{ severity: "error" as const, code: "source_details_failed", message: "Damaged structure" }] }
  const { rerender } = render(<ProjectValidationNotice key="study" validation={failure} onDismiss={onDismiss} />)
  await waitFor(() => expect(onDismiss).toHaveBeenCalledWith(failure))
  rerender(<ProjectValidationNotice key="study" validation={null} onDismiss={onDismiss} />)
  const repeated = structuredClone(failure)
  rerender(<ProjectValidationNotice key="study" validation={repeated} onDismiss={onDismiss} />)
  await waitFor(() => expect(onDismiss).toHaveBeenCalledWith(repeated))
  expect(showProjectNotice).toHaveBeenCalledTimes(1)
  rerender(<ProjectValidationNotice key="another-project" validation={repeated} onDismiss={onDismiss} />)
  await waitFor(() => expect(showProjectNotice).toHaveBeenCalledTimes(2))
})

it("keeps an error visible when the native dialog fails", async () => {
  window.rxncanvasDesktop = { showProjectNotice: vi.fn().mockRejectedValue(new Error("window closed")) } as unknown as RxnCanvasDesktopApi
  render(<ProjectValidationNotice validation={validation} onDismiss={vi.fn()} />)
  expect(await screen.findByRole("alert")).toHaveTextContent(validation.issues[0].message)
})
