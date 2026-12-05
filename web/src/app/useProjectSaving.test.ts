import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { buildProjectPackage } from "../domain/projectPackages"
import { useProjectSaving, type ProjectSaveInput } from "./useProjectSaving"
import { projectDocumentState, sameProjectDocumentState } from "./projectDocumentState"
import type { RxnCanvasDesktopApi } from "./appRuntimeEffects"

function input(id = "study", label = "Study"): ProjectSaveInput {
  return {
    project: { id, label, meta: "open" }, files: [], lifecycleGeneration: 0,
    activeCanvasId: "canvas-1", canvases: [{
      id: "canvas-1", label: "Path", nodes: [], edges: [], barriers: [], annotations: [],
      viewport: { x: 0, y: 0, zoom: 1 }, selectedNodeIds: [], selectedEdgeIds: [], selectedBarrierIds: [],
    }],
  }
}

function harness(inputs = [input()], enabled = false) {
  const onSaved = vi.fn()
  const onValidation = vi.fn()
  const imports = new Map<string, number>()
  const hook = renderHook(({ items, automatic }) => useProjectSaving({
    inputs: items, autosaveEnabled: automatic, imports, onSaved, onValidation,
  }), { initialProps: { items: inputs, automatic: enabled } })
  return { ...hook, onSaved, onValidation, imports }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

describe("project saving", () => {
  let saveProjectPackage: ReturnType<typeof vi.fn>
  let autosaveProjectPackage: ReturnType<typeof vi.fn>
  beforeEach(() => {
    vi.useFakeTimers()
    saveProjectPackage = vi.fn(async (payload) => ({ canceled: false, applied: true, revision: payload.revision + 1, filePath: "/Study.rxncanvas" }))
    autosaveProjectPackage = vi.fn(async (payload) => ({ canceled: false, applied: true, revision: payload.revision + 1, filePath: "/Study.rxncanvas" }))
    const createProject = vi.fn(async ({ projectId }) => ({ projectId, revision: 0 }))
    Object.defineProperty(window, "rxncanvasDesktop", { configurable: true, value: { createProject, saveProjectPackage, autosaveProjectPackage } as unknown as RxnCanvasDesktopApi })
  })
  afterEach(() => { delete window.rxncanvasDesktop; vi.useRealTimers() })

  it("starts unsaved, leaves autosave off, and makes ordinary Save the baseline", async () => {
    const hook = harness()
    expect(hook.result.current.isDirty("study")).toBe(true)
    expect(hook.result.current.dirtyCanvasIds.get("study")).toEqual(["canvas-1"])
    await act(() => vi.advanceTimersByTimeAsync(2000))
    expect(autosaveProjectPackage).not.toHaveBeenCalled()
    await act(() => hook.result.current.save("study"))
    expect(hook.result.current.isDirty("study")).toBe(false)
    expect(hook.result.current.dirtyCanvasIds.get("study")).toEqual([])
    expect(saveProjectPackage).toHaveBeenCalledTimes(1)
  })

  it("provides saved source metadata to the completion handler", async () => {
    const original = input()
    original.files = [{ id: "source", name: "source.log", kind: "Gaussian", size: 20, status: "ready", preview: "", storedPath: "sources/source.log", checksum: `sha256:${"a".repeat(64)}` }]
    const hook = harness([original])
    await act(() => hook.result.current.save("study"))
    expect(hook.onSaved).toHaveBeenCalledWith(original, expect.objectContaining({ filePath: "/Study.rxncanvas" }), [
      expect.objectContaining({ id: "source", storedPath: "sources/source.log", checksum: `sha256:${"a".repeat(64)}` }),
    ])
  })

  it("autosaves only after a destination exists and stops when disabled", async () => {
    const hook = harness([input()], true)
    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(autosaveProjectPackage).not.toHaveBeenCalled()
    await act(() => hook.result.current.save("study"))
    hook.rerender({ items: [input("study", "Edited")], automatic: true })
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(autosaveProjectPackage).toHaveBeenCalledTimes(1)
    hook.rerender({ items: [input("study", "More edits")], automatic: false })
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(autosaveProjectPackage).toHaveBeenCalledTimes(1)
    expect(hook.result.current.isDirty("study")).toBe(true)
  })

  it("keeps edits made during an in-flight save dirty, and undo restores the saved baseline", async () => {
    const job = deferred<any>()
    saveProjectPackage.mockImplementationOnce(() => job.promise)
    const original = input()
    original.canvases.push({ ...original.canvases[0], id: "canvas-2", label: "Other path" })
    const hook = harness([original])
    let saving!: Promise<boolean>
    act(() => { saving = hook.result.current.save("study") })
    const edited = structuredClone(original)
    edited.canvases[1].label = "Changed while saving"
    hook.rerender({ items: [edited], automatic: false })
    expect(hook.result.current.dirtyCanvasIds.get("study")).toEqual(["canvas-1", "canvas-2"])
    await act(async () => { job.resolve({ canceled: false, filePath: "/Study.rxncanvas" }); await saving })
    expect(hook.result.current.isDirty("study")).toBe(true)
    expect(hook.result.current.dirtyCanvasIds.get("study")).toEqual(["canvas-2"])
    hook.rerender({ items: [original], automatic: false })
    expect(hook.result.current.isDirty("study")).toBe(false)
    expect(hook.result.current.dirtyCanvasIds.get("study")).toEqual([])
  })

  it("tracks each canvas against the saved document and keeps its marker after canceled or failed saves", async () => {
    const original = input()
    original.canvases.push({ ...original.canvases[0], id: "canvas-2", label: "Other path" })
    const hook = harness([original])
    act(() => hook.result.current.markOpened(original, "/Study.rxncanvas"))
    expect(hook.result.current.dirtyCanvasIds.get("study")).toEqual([])
    const edited = structuredClone(original)
    edited.canvases[0].annotations = [{ id: "text", type: "text", text: "Edited", position: { x: 20, y: 30 } }]
    edited.activeCanvasId = "canvas-2"
    edited.canvases[1].viewport = { x: 100, y: 50, zoom: 2 }
    hook.rerender({ items: [edited], automatic: false })
    expect(hook.result.current.dirtyCanvasIds.get("study")).toEqual(["canvas-1"])
    saveProjectPackage.mockResolvedValueOnce({ canceled: true })
    await act(() => hook.result.current.save("study"))
    expect(hook.result.current.dirtyCanvasIds.get("study")).toEqual(["canvas-1"])
    saveProjectPackage.mockRejectedValueOnce(new Error("disk full"))
    await act(() => hook.result.current.save("study"))
    expect(hook.result.current.dirtyCanvasIds.get("study")).toEqual(["canvas-1"])
    await act(() => hook.result.current.save("study"))
    expect(hook.result.current.dirtyCanvasIds.get("study")).toEqual([])
    hook.rerender({ items: [{ ...edited, energySettings: { baselineNodeId: null, energySource: "gas" } }], automatic: false })
    expect(hook.result.current.dirtyCanvasIds.get("study")).toEqual(["canvas-1", "canvas-2"])
  })

  it("detects content edits across the document and recognizes an equivalent reopened baseline", () => {
    const original = input()
    original.files = [{ id: "source", name: "source.log", kind: "Gaussian", size: 20, status: "staged", preview: "original" }]
    original.canvases[0].nodes = [{
      id: "a", label: "A", formula: "H2", kind: "intermediate", method: "test", solvent: "none",
      energyGas: -1, energySolution: -1, energyUnit: "hartree", position: { x: 0, y: 0 },
    }]
    const hook = harness([original])
    act(() => hook.result.current.markOpened(original, "/Study.rxncanvas"))
    const edits: Array<(value: ProjectSaveInput) => void> = [
      (value) => { value.files[0].preview = "changed" },
      (value) => { value.canvases[0].nodes[0].position.x = 20 },
      (value) => { value.canvases[0].nodes[0].energyGas = -2 },
      (value) => { value.canvases[0].edges.push({ id: "edge", sourceId: "a", targetId: "b", label: "" }) },
      (value) => { value.canvases[0].barriers.push({ id: "barrier", sourceId: "a", targetId: "b", label: "" }) },
      (value) => { value.canvases[0].label = "Renamed path" },
      (value) => { value.canvases.push({ ...value.canvases[0], id: "another" }) },
    ]
    for (const edit of edits) {
      const changed = structuredClone(original)
      edit(changed)
      hook.rerender({ items: [changed], automatic: false })
      expect(hook.result.current.isDirty("study")).toBe(true)
      hook.rerender({ items: [structuredClone(original)], automatic: false })
      expect(hook.result.current.isDirty("study")).toBe(false)
    }
    const relocated = structuredClone(original)
    relocated.files[0].sourcePath = "/another-computer/source.log"
    relocated.files[0].storedPath = "sources/source.log"
    hook.rerender({ items: [relocated], automatic: false })
    expect(hook.result.current.isDirty("study")).toBe(false)
  })

  it("guards all projects and keeps the document open after cancelled or failed saves", async () => {
    const hook = harness([input(), input("other", "Other")])
    let closing!: Promise<boolean>
    act(() => { closing = hook.result.current.guardProjects() })
    await act(async () => { await Promise.resolve() })
    expect(hook.result.current.confirmation?.label).toBe("Study")
    act(() => hook.result.current.choose("discard"))
    await act(async () => { await Promise.resolve() })
    expect(hook.result.current.confirmation?.label).toBe("Other")
    act(() => hook.result.current.choose("cancel"))
    await expect(closing).resolves.toBe(false)
    saveProjectPackage.mockRejectedValueOnce(new Error("disk full"))
    act(() => { closing = hook.result.current.guardProjects(["study"]) })
    await act(async () => { await Promise.resolve() })
    await act(async () => { hook.result.current.choose("save"); await closing })
    expect(hook.onValidation).toHaveBeenLastCalledWith("study", expect.objectContaining({ valid: false }))
    expect(hook.result.current.isDirty("study")).toBe(true)
    expect(await closing).toBe(false)
  })

  it("keeps a discarded document suspended while removal waits for background work", async () => {
    const original = input()
    const hook = harness([original], true)
    act(() => hook.result.current.markOpened(original, "/Study.rxncanvas"))
    hook.rerender({ items: [input("study", "Discarded edit")], automatic: true })
    let closing!: Promise<boolean>
    act(() => { closing = hook.result.current.guardProjects(["study"]) })
    await act(async () => { await Promise.resolve() })
    await act(async () => { hook.result.current.choose("discard"); await closing })
    expect(await closing).toBe(true)
    hook.rerender({ items: [input("study", "Background import finished")], automatic: true })
    await act(() => vi.advanceTimersByTimeAsync(2000))
    expect(autosaveProjectPackage).not.toHaveBeenCalled()
    await act(() => hook.result.current.save("study"))
    expect(saveProjectPackage).not.toHaveBeenCalled()
  })

  it("successful Save allows close", async () => {
    const hook = harness()
    let closing!: Promise<boolean>
    act(() => { closing = hook.result.current.guardProjects() })
    await act(async () => { await Promise.resolve() })
    await act(async () => { hook.result.current.choose("save"); await closing })
    expect(await closing).toBe(true)
  })

  it("shows desktop save errors natively and saves current edits when Save As is chosen", async () => {
    const showProjectNotice = vi.fn(async () => ({ action: "saveAs" as const }))
    Object.assign(window.rxncanvasDesktop!, { showProjectNotice })
    saveProjectPackage.mockResolvedValueOnce({ canceled: false, applied: true, revision: 1, error: { code: "document_conflict", message: "The file changed outside this window." } })
    const hook = harness()
    await act(() => hook.result.current.save("study"))
    expect(showProjectNotice).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not save Study", allowSaveAs: true }))
    expect(hook.onValidation.mock.calls.some(([, validation]) => validation?.valid === false)).toBe(false)
    expect(saveProjectPackage).toHaveBeenLastCalledWith(expect.objectContaining({ saveAs: true, revision: 1 }))
    expect(hook.result.current.isDirty("study")).toBe(false)
  })

  it("keeps a failed autosave dirty without repeatedly interrupting editing", async () => {
    const showProjectNotice = vi.fn(async () => ({ action: "dismiss" as const }))
    Object.assign(window.rxncanvasDesktop!, { showProjectNotice })
    const original = input()
    const hook = harness([original], true)
    act(() => hook.result.current.markOpened(original, "/Study.rxncanvas"))
    autosaveProjectPackage.mockRejectedValue(new Error("disk full"))
    hook.rerender({ items: [input("study", "First edit")], automatic: true })
    await act(() => vi.advanceTimersByTimeAsync(1000))
    hook.rerender({ items: [input("study", "Second edit")], automatic: true })
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(autosaveProjectPackage).toHaveBeenCalledTimes(1)
    expect(showProjectNotice).toHaveBeenCalledTimes(1)
    expect(hook.result.current.isDirty("study")).toBe(true)
    await act(() => hook.result.current.save("study"))
    expect(hook.result.current.isDirty("study")).toBe(false)
  })

  it("finishes a chosen Save As before a concurrent close checks for unsaved edits", async () => {
    const choice = deferred<{ action: "saveAs" }>()
    Object.assign(window.rxncanvasDesktop!, { showProjectNotice: vi.fn(() => choice.promise) })
    saveProjectPackage.mockResolvedValueOnce({ canceled: false, applied: true, revision: 1, error: { code: "document_conflict", message: "Changed externally" } })
    const hook = harness()
    let saving!: Promise<boolean>
    let closing!: Promise<boolean>
    act(() => { saving = hook.result.current.save("study") })
    await act(() => vi.advanceTimersByTimeAsync(0))
    act(() => { closing = hook.result.current.guardProjects() })
    await act(async () => { choice.resolve({ action: "saveAs" }); await saving; await closing })
    expect(await saving).toBe(true)
    expect(await closing).toBe(true)
    expect(saveProjectPackage).toHaveBeenLastCalledWith(expect.objectContaining({ saveAs: true }))
    expect(hook.result.current.confirmation).toBeNull()
  })

  it("resumes autosave after a manual save was refused during an import", async () => {
    const original = input()
    const hook = harness([original], true)
    act(() => hook.result.current.markOpened(original, "/Study.rxncanvas"))
    hook.rerender({ items: [input("study", "Edited")], automatic: true })
    hook.imports.set("study", 1)
    await act(() => hook.result.current.save("study"))
    expect(saveProjectPackage).not.toHaveBeenCalled()
    hook.imports.delete("study")
    await act(() => hook.result.current.save("study", { automatic: true }))
    expect(autosaveProjectPackage).toHaveBeenCalledTimes(1)
    expect(hook.result.current.isDirty("study")).toBe(false)
  })

  it("cancelling close resumes autosave and ignores Save commands while a prompt is open", async () => {
    const original = input()
    const hook = harness([original], true)
    act(() => hook.result.current.markOpened(original, "/Study.rxncanvas"))
    hook.rerender({ items: [input("study", "Edited")], automatic: true })
    let closing!: Promise<boolean>
    act(() => { closing = hook.result.current.guardProjects() })
    await act(async () => { await Promise.resolve() })
    await act(() => hook.result.current.save("study"))
    await act(() => vi.advanceTimersByTimeAsync(2000))
    expect(saveProjectPackage).not.toHaveBeenCalled()
    expect(autosaveProjectPackage).not.toHaveBeenCalled()
    await act(async () => { hook.result.current.choose("cancel"); await closing })
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(await closing).toBe(false)
    expect(autosaveProjectPackage).toHaveBeenCalledTimes(1)
  })

  it("does not save partial imports and can retry once the import completes", async () => {
    const hook = harness()
    hook.imports.set("study", 1)
    await act(() => hook.result.current.save("study"))
    expect(saveProjectPackage).not.toHaveBeenCalled()
    expect(hook.result.current.isDirty("study")).toBe(true)
    hook.imports.delete("study")
    await act(() => hook.result.current.save("study", { saveAs: true }))
    expect(saveProjectPackage).toHaveBeenCalledWith(expect.objectContaining({ saveAs: true }))
  })

  it("autosaves different projects independently and ignores a result from a removed lifecycle", async () => {
    const job = deferred<any>()
    autosaveProjectPackage.mockImplementationOnce(() => job.promise)
    const first = input()
    const second = input("other", "Other")
    const hook = harness([first, second], true)
    act(() => {
      hook.result.current.markOpened(first, "/first.rxncanvas")
      hook.result.current.markOpened(second, "/other.rxncanvas")
    })
    hook.rerender({ items: [input("study", "Edit A"), input("other", "Edit B")], automatic: true })
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(autosaveProjectPackage).toHaveBeenCalledTimes(2)
    hook.rerender({ items: [input("other", "Edit B")], automatic: true })
    await act(async () => { job.resolve({ canceled: false, filePath: "/first.rxncanvas" }); await Promise.resolve() })
    expect(hook.onSaved.mock.calls.map(([saved]) => saved.project.id)).toEqual(["other"])
  })
})

it("ignores view changes but detects exact image, energy, edge and node edits", () => {
  const original = input()
  const base = projectDocumentState(original)
  const changed = structuredClone(original)
  changed.activeCanvasId = "another-view"
  changed.project.meta = "selected"
  changed.canvases[0].viewport = { x: 150, y: -20, zoom: 0.4 }
  changed.canvases[0].selectedNodeIds = ["node"]
  expect(sameProjectDocumentState(projectDocumentState(changed), base)).toBe(true)
  changed.energySettings = { baselineNodeId: "node", energySource: "gas" }
  expect(sameProjectDocumentState(projectDocumentState(changed), base)).toBe(false)
  const image = { id: "image", type: "image" as const, position: { x: 1, y: 2 }, width: 20, height: 20, dataUrl: "data:image/png;base64,AAAA" }
  const withImage = { ...original, canvases: [{ ...original.canvases[0], annotations: [image] }] }
  const differentImage = { ...original, canvases: [{ ...original.canvases[0], annotations: [{ ...image, dataUrl: "data:image/png;base64,BBBB" }] }] }
  expect(sameProjectDocumentState(projectDocumentState(withImage), projectDocumentState(differentImage))).toBe(false)

  const withCmpText = { ...original, canvases: [{ ...original.canvases[0], comparisonAnnotations: [{ id: "cmp-1", type: "text" as const, text: "Barrier", position: { x: 10, y: 20 } }] }] }
  expect(sameProjectDocumentState(projectDocumentState(withCmpText), base)).toBe(false)
  const savedCmpImg = { ...original, canvases: [{ ...original.canvases[0], comparisonAnnotations: [{ ...image, imageFile: "images/" + "a".repeat(64) + ".png", imageMediaType: "image/png", dataUrl: "" }] }] }
  const hydratedCmpImg = { ...original, canvases: [{ ...original.canvases[0], comparisonAnnotations: [{ ...image, imageFile: "images/" + "a".repeat(64) + ".png", imageMediaType: "image/png", dataUrl: "data:image/png;base64,AAAA" }] }] }
  expect(sameProjectDocumentState(projectDocumentState(hydratedCmpImg), projectDocumentState(savedCmpImg))).toBe(true)

  expect(buildProjectPackage(changed.project, [], changed.canvases, { activeCanvasId: changed.activeCanvasId, energySettings: changed.energySettings }).energySettings).toEqual(changed.energySettings)
})
