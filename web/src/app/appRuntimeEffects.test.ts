import { afterEach, describe, expect, it, vi } from "vitest"
import { graphRows, type OverviewRows } from "../../shared/project-rows.mjs"
import { buildProjectPackage } from "../domain/projectPackages"
import { forgetStorageSession, type StorageOpenResult } from "./projectStorage"
import {
  autosaveProjectPackageToRuntime, forgetProjectInRuntime, openProjectPackageFromRuntime,
  saveProjectPackageToRuntime, restoreStartupProjectFromRuntime, setActiveProjectInRuntime,
  subscribeProjectPackageRuntimeMenus, watchDesktopEngineStatus, type RxnCanvasDesktopApi,
} from "./appRuntimeEffects"

const canvases = [{ id: "canvas", label: "Path", nodes: [], edges: [], barriers: [],
  viewport: { x: 0, y: 0, zoom: 1 }, selectedNodeIds: [], selectedEdgeIds: [], selectedBarrierIds: [] }]
function opened(id = "study"): StorageOpenResult {
  const project = buildProjectPackage({ id, label: id, meta: "" }, [], canvases, { activeCanvasId: "canvas" })
  const rows = graphRows(project)
  return { projectId: id, revision: 0, filePath: "/tmp/" + id + ".rxncanvas", overview: {
    ...rows, project: rows.project[0], sources: [], source_parses: [], structures: [], candidates: [], parse_warnings: [],
  } as OverviewRows }
}
function desktopApi(overrides: Partial<RxnCanvasDesktopApi> = {}): RxnCanvasDesktopApi {
  return {
    platform: "darwin", chooseFiles: vi.fn(), saveReportArtifact: vi.fn(),
    getEngineStatus: vi.fn(async () => ({ ok: true as const, data: { status: "ready" as const, engineVersion: "test", capabilities: [] } })),
    createProject: vi.fn(async ({ projectId }) => opened(projectId)),
    openProjectPackage: vi.fn(async () => opened()),
    saveProjectPackage: vi.fn(async payload => ({ canceled: false, applied: true, revision: payload.revision + 1, filePath: "/tmp/study.rxncanvas" })),
    onMenuImportFiles: vi.fn(() => vi.fn()), onMenuOpenProject: vi.fn(() => vi.fn()),
    onMenuSaveProject: vi.fn(() => vi.fn()), onMenuExport: vi.fn(() => vi.fn()), onOpenProjectContent: vi.fn(() => vi.fn()),
    ...overrides,
  }
}
afterEach(() => { ["study", "older", "newer"].forEach(forgetStorageSession); vi.useRealTimers() })

describe("project runtime", () => {
  it("opens the browser picker without a desktop API", async () => {
    const click = vi.fn(), restoreProjectPackage = vi.fn()
    await openProjectPackageFromRuntime({ desktopApi: undefined, projectInput: { click } as unknown as HTMLInputElement, restoreProjectPackage })
    expect(click).toHaveBeenCalledOnce()
    expect(restoreProjectPackage).not.toHaveBeenCalled()
  })
  it("restores a desktop overview and native menu open", async () => {
    let emit!: (payload: StorageOpenResult) => void
    const unsubscribe = vi.fn()
    const api = desktopApi({ onOpenProjectContent: vi.fn(callback => { emit = callback; return unsubscribe }) })
    const restoreProjectPackage = vi.fn()
    await openProjectPackageFromRuntime({ desktopApi: api, projectInput: null, restoreProjectPackage })
    expect(JSON.parse(restoreProjectPackage.mock.calls[0][0]).project.id).toBe("study")
    const dispose = subscribeProjectPackageRuntimeMenus({ desktopApi: api, openProjectPackage: vi.fn(), saveProjectPackage: vi.fn(), restoreProjectPackage })
    emit(opened("newer"))
    await vi.waitFor(() => expect(restoreProjectPackage).toHaveBeenCalledTimes(2))
    expect(JSON.parse(restoreProjectPackage.mock.calls[1][0]).project.id).toBe("newer")
    dispose()
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
  it("manual save sends normalized row changes and autosave uses the same revision", async () => {
    const autosaveProjectPackage = vi.fn(async payload => ({ canceled: false, applied: true, revision: payload.revision + 1, filePath: "/tmp/study.rxncanvas" }))
    const api = desktopApi({ autosaveProjectPackage })
    const setProjectValidation = vi.fn()
    const input = { desktopApi: api, project: { id: "study", label: "Study", meta: "" }, files: [], canvases, activeCanvasId: "canvas", setProjectValidation }
    await saveProjectPackageToRuntime(input)
    expect(api.saveProjectPackage).toHaveBeenCalledWith(expect.objectContaining({ defaultName: "study.rxncanvas", projectId: "study", revision: 0, changes: expect.any(Object) }))
    await autosaveProjectPackageToRuntime({ ...input, project: { ...input.project, label: "Updated" } })
    expect(autosaveProjectPackage).toHaveBeenCalledWith(expect.objectContaining({ revision: 1, changes: expect.objectContaining({ tables: expect.objectContaining({ project: expect.any(Object) }) }) }))
    expect(setProjectValidation).toHaveBeenCalledWith(null)
  })
  it("shares one startup request across subscriptions and isolates cancellation", async () => {
    let resolve!: (value: { canceled: boolean; projectContents: StorageOpenResult[] }) => void
    const pending = new Promise<{ canceled: boolean; projectContents: StorageOpenResult[] }>(done => { resolve = done })
    const api = desktopApi({ getStartupProjectContent: vi.fn(() => pending) })
    const first = vi.fn(), second = vi.fn(), settled = vi.fn()
    const cancel = restoreStartupProjectFromRuntime({ desktopApi: api, restoreProjectPackages: first })
    restoreStartupProjectFromRuntime({ desktopApi: api, restoreProjectPackages: second, onSettled: settled })
    cancel()
    resolve({ canceled: false, projectContents: [opened("older"), opened("newer")] })
    await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce())
    expect(api.getStartupProjectContent).toHaveBeenCalledOnce()
    expect(first).not.toHaveBeenCalled()
    expect(second.mock.calls[0][0].map((item: { content: string }) => JSON.parse(item.content).project.id)).toEqual(["older", "newer"])
  })
  it("starts a fresh startup request after the one-shot request settles", async () => {
    const api = desktopApi({ getStartupProjectContent: vi.fn(async () => ({ canceled: true })) })
    const settled = vi.fn()
    restoreStartupProjectFromRuntime({ desktopApi: api, restoreProjectPackages: vi.fn(), onSettled: settled })
    await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce())
    restoreStartupProjectFromRuntime({ desktopApi: api, restoreProjectPackages: vi.fn(), onSettled: settled })
    await vi.waitFor(() => expect(settled).toHaveBeenCalledTimes(2))
    expect(api.getStartupProjectContent).toHaveBeenCalledTimes(2)
  })
  it("persists active project and retries a failed forget", async () => {
    const setActiveProject = vi.fn(async () => ({ ok: true }))
    const forgetProject = vi.fn().mockRejectedValueOnce(new Error("busy")).mockResolvedValue({ ok: true })
    const api = desktopApi({ setActiveProject, forgetProject })
    setActiveProjectInRuntime({ desktopApi: api, projectId: "study" })
    expect(setActiveProject).toHaveBeenCalledWith({ projectId: "study", projectDirectory: undefined })
    expect(await forgetProjectInRuntime({ desktopApi: api, projectId: "study", retryDelaysMs: [0] })).toBe(true)
    expect(forgetProject).toHaveBeenCalledTimes(2)
  })
  it("rechecks engine failures until recovery without overlapping requests", async () => {
    vi.useFakeTimers()
    const ready = { ok: true as const, data: { status: "ready" as const, engineVersion: "test", capabilities: [] } }
    const getEngineStatus = vi.fn().mockResolvedValueOnce({ ok: false, error: { code: "timeout", message: "Timed out" } }).mockRejectedValueOnce(new Error("Restarting")).mockResolvedValue(ready)
    const setEngineStatus = vi.fn()
    const dispose = watchDesktopEngineStatus({ desktopApi: desktopApi({ getEngineStatus }), setEngineStatus })
    await vi.advanceTimersByTimeAsync(10000)
    expect(getEngineStatus).toHaveBeenCalledTimes(3)
    expect(setEngineStatus).toHaveBeenLastCalledWith(ready)
    await vi.advanceTimersByTimeAsync(30000)
    expect(getEngineStatus).toHaveBeenCalledTimes(3)
    dispose()
  })
})
