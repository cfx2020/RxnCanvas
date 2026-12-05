import { Blob as NodeBlob, File as NodeFile } from "node:buffer"
import { createRequire } from "node:module"
import { createServer } from "node:http"
import { webcrypto } from "node:crypto"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, expect, it, vi } from "vitest"
import { buildProjectPackage, parseProjectPackage } from "../domain/projectPackages"
import { openBrowserProjectArchive } from "./browserProjectDocuments"
import { createStoredProject, saveStoredProject, stageStoredSource, loadSourceDetails, loadProjectImage, forgetStorageSession } from "./projectStorage"
import { downloadData } from "./browserDownloads"
import type { ProjectPackageSerializationInput } from "./projectPackageWorkflow"

vi.mock("./browserDownloads", () => ({ downloadData: vi.fn() }))
const require = createRequire(import.meta.url)
const { createBrowserProjectMiddleware } = require("../../scripts/browser-projects.cjs")
const { ProjectDocuments } = require("../../electron/project-documents.cjs")
const nativeFetch = globalThis.fetch
const middleware = createBrowserProjectMiddleware()
const server = createServer((req, res) => middleware(req, res, () => { res.statusCode = 404; res.end() }))
let address: string
const ids = new Set<string>()

beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
  address = "http://127.0.0.1:" + (server.address() as { port: number }).port
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => nativeFetch(new URL(url, address), init))
  vi.stubGlobal("crypto", webcrypto)
})
afterAll(async () => {
  ids.forEach(forgetStorageSession)
  await middleware.dispose()
  await new Promise<void>(resolve => server.close(() => resolve()))
  vi.unstubAllGlobals()
})

function input(id: string): ProjectPackageSerializationInput {
  const project = buildProjectPackage({ id, label: "Ni", meta: "open" }, [], [{
    id: "canvas", label: "Path", nodes: [], edges: [], barriers: [],
    viewport: { x: 0, y: 0, zoom: 1 }, selectedNodeIds: [], selectedEdgeIds: [], selectedBarrierIds: [],
  }], { activeCanvasId: "canvas", energySettings: { baselineNodeId: null, energySource: "gas" } })
  ids.add(id)
  return { ...project, canvases: project.canvases!, activeCanvasId: project.activeCanvasId! }
}

it("browser and desktop roundtrip SQLite originals, images and lazy scientific details", async () => {
  const state = input("browser-study")
  await createStoredProject(state)
  const raw = new Uint8Array([0, 255, 65, 13, 10, 66, 67])
  const coordinatePreview = { atomCount: 1, has3d: true, elements: ["Ni"], previewKind: "text", atoms: [{ element: "Ni", x: 1, y: 2, z: 3 }] }
  const source = await stageStoredSource(state.project.id, {
    id: "raw", name: "Ni.log", size: raw.length, kind: "Gaussian", status: "parsed", preview: "",
    parse: {
      label: "Ni", sourceKind: "Gaussian", formula: "Ni", kind: "intermediate", method: "B3LYP", solvent: "water",
      energyGas: -100.123456789, energySolution: -100.1, energyUnit: "hartree", parsed: true, parserId: "cclib", parserVersion: "test",
      objectCount: 2, warnings: [], coordinatePreview,
      candidates: [null, coordinatePreview].map((preview, index) => ({
        candidateId: "same-id", objectIndex: index + 5, label: "Ni-" + index, formula: "Ni", charge: 0, spinMultiplicity: 1,
        method: "B3LYP", energyGas: -100 - index, energySolution: null, energyUnit: "hartree", coordinatePreview: preview,
        roleHint: "final", warnings: [],
      })),
    },
  }, new NodeBlob([raw]) as unknown as Blob)
  state.files.push(source)
  state.canvases[0].annotations = [{ id: "image", type: "image", dataUrl: "data:image/png;base64,AP9B", position: { x: 0, y: 0 }, width: 20, height: 20 }]
  const result = await saveStoredProject(state, "Ni.rxncanvas", false)
  expect(result.canceled).toBe(false)
  expect(downloadData).toHaveBeenLastCalledWith("Ni.rxncanvas", expect.any(Uint8Array), "application/vnd.sqlite3")
  const downloaded = vi.mocked(downloadData).mock.calls.at(-1)![1] as Uint8Array
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-browser-test-"))
  const desktop = new ProjectDocuments(path.join(root, "sessions"))
  try {
    const filePath = path.join(root, "Ni.rxncanvas")
    await fs.writeFile(filePath, downloaded)
    const opened = await desktop.open(filePath)
    expect(opened.overview.project.energy_source).toBe("gas")
    expect(opened.overview.source_parses[0].energy_gas).toBe(-100.123456789)
    expect(opened.overview.structure_atoms).toBeUndefined()
    const extracted = await desktop.request(opened.projectId, "materialize", { sourceId: "raw", sha256: source.checksum!.slice(7) })
    expect([...await fs.readFile(extracted.filePath)]).toEqual([...raw])
    const content = await openBrowserProjectArchive(new NodeFile([new Uint8Array(downloaded).buffer], "Ni.rxncanvas") as unknown as File)
    const reopened = parseProjectPackage(content)!
    ids.add(reopened.project.id)
    expect(reopened.files[0].parse!.coordinatePreview!.atoms).toBeUndefined()
    const details = await loadSourceDetails(reopened.project.id, reopened.files, ["atoms", "modes", "displacements"])
    expect(details[0].parse!.coordinatePreview!.atoms).toEqual(coordinatePreview.atoms)
    expect(details[0].parse!.candidates.map(c => c.candidateId)).toEqual(["same-id", "same-id"])
    const savedAgain = await saveStoredProject({ ...reopened, canvases: reopened.canvases!, activeCanvasId: reopened.activeCanvasId! }, "Ni-again.rxncanvas", false)
    expect(savedAgain.canceled).toBe(false)
  } finally { await desktop.dispose(); await fs.rm(root, { recursive: true, force: true }) }
})

it("rejects a source reference without original bytes", async () => {
  const state = input("missing-original")
  await createStoredProject(state)
  state.files.push({ id: "missing", name: "missing.log", size: 1, kind: "Gaussian", status: "ready", preview: "" })
  await expect(saveStoredProject(state, "Missing.rxncanvas", false)).rejects.toThrow("missing.log")
})

it("rejects unsupported files and cross-origin requests", async () => {
  await expect(openBrowserProjectArchive(new NodeFile(["PK bogus ZIP"], "bad.rxncanvas") as unknown as File)).rejects.toThrow()
  const response = await nativeFetch(address + "/api/project/create", {
    method: "POST", headers: { "content-type": "application/json", "x-rxncanvas-request": "1", origin: "https://elsewhere.invalid" }, body: "{}",
  })
  expect(response.status).toBe(403)
})

it("roundtrips path comparison text and deduplicated images through browser SQLite without duplicating dataUrl or leaking across surfaces", async () => {
  const state = input("comparison-study")
  state.canvases.push({
    id: "canvas-2", label: "Second", nodes: [], edges: [], barriers: [],
    annotations: [], comparisonAnnotations: [],
    viewport: { x: 0, y: 0, zoom: 1 }, selectedNodeIds: [], selectedEdgeIds: [], selectedBarrierIds: [],
  })
  await createStoredProject(state)
  const sharedDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
  state.canvases[0].annotations = [
    { id: "canvas-note", type: "text", text: "Graph note", position: { x: 25, y: 35 } },
    { id: "canvas-img", type: "image", dataUrl: sharedDataUrl, position: { x: 40, y: 50 }, width: 100, height: 80, name: "shared.png" },
  ]
  state.canvases[0].comparisonAnnotations = [
    { id: "cmp-note", type: "text", text: "Comparison barrier note", position: { x: 180, y: 210 } },
    { id: "cmp-img", type: "image", dataUrl: sharedDataUrl, position: { x: 260, y: 140 }, width: 120, height: 90, name: "shared.png" },
  ]
  state.canvases[1].comparisonAnnotations = [
    { id: "cmp-c2-note", type: "text", text: "Canvas 2 comparison note", position: { x: 75, y: 95 } },
  ]

  const saved = await saveStoredProject(state, "ComparisonStudy.rxncanvas", false)
  expect(saved.canceled).toBe(false)
  // Saved JSON summary must reference imageFile and not duplicate base64 dataUrl.
  expect(saved.content).not.toContain("iVBORw0KGgo")

  const downloaded = vi.mocked(downloadData).mock.calls.at(-1)![1] as Uint8Array
  const reopenedContent = await openBrowserProjectArchive(new NodeFile([new Uint8Array(downloaded).buffer], "ComparisonStudy.rxncanvas") as unknown as File)
  const reopened = parseProjectPackage(reopenedContent)!
  ids.add(reopened.project.id)

  const c1 = reopened.canvases![0]
  const c2 = reopened.canvases![1]
  expect(c1.annotations).toHaveLength(2)
  expect(c1.comparisonAnnotations).toHaveLength(2)
  expect(c2.annotations).toEqual([])
  expect(c2.comparisonAnnotations).toEqual([
    { id: "cmp-c2-note", type: "text", text: "Canvas 2 comparison note", position: { x: 75, y: 95 }, width: undefined },
  ])
  expect(c1.comparisonAnnotations![0]).toMatchObject({ id: "cmp-note", type: "text", text: "Comparison barrier note", position: { x: 180, y: 210 } })

  const canvasImg = c1.annotations![1]
  const cmpImg = c1.comparisonAnnotations![1]
  expect(canvasImg.type === "image" && cmpImg.type === "image").toBe(true)
  if (canvasImg.type === "image" && cmpImg.type === "image") {
    expect(cmpImg.imageFile).toBe(canvasImg.imageFile)
    expect(cmpImg.dataUrl).toBe("")
    expect(cmpImg.position).toEqual({ x: 260, y: 140 })
    const hydrated = await loadProjectImage(reopened.project.id, cmpImg.imageFile!, cmpImg.imageMediaType!)
    expect(hydrated).toBe(sharedDataUrl)
  }

  // Delete image from comparison only, re-save, reopen -> canvas image must remain readable!
  const nextInput: ProjectPackageSerializationInput = {
    ...reopened,
    canvases: reopened.canvases!.map((canvas, idx) => idx === 0
      ? { ...canvas, comparisonAnnotations: canvas.comparisonAnnotations!.filter(a => a.id !== "cmp-img") }
      : canvas),
    activeCanvasId: reopened.activeCanvasId!,
  }
  await saveStoredProject(nextInput, "ComparisonStudyAfterDelete.rxncanvas", false)
  const downloadedAfterDelete = vi.mocked(downloadData).mock.calls.at(-1)![1] as Uint8Array
  const reopenedAfterDelete = parseProjectPackage(
    await openBrowserProjectArchive(new NodeFile([new Uint8Array(downloadedAfterDelete).buffer], "ComparisonStudyAfterDelete.rxncanvas") as unknown as File),
  )!
  ids.add(reopenedAfterDelete.project.id)
  const remainingCanvasImg = reopenedAfterDelete.canvases![0].annotations!.find(a => a.id === "canvas-img")
  expect(remainingCanvasImg?.type).toBe("image")
  if (remainingCanvasImg?.type === "image") {
    expect(await loadProjectImage(reopenedAfterDelete.project.id, remainingCanvasImg.imageFile!, remainingCanvasImg.imageMediaType!)).toBe(sharedDataUrl)
  }
})
