import { Blob as NodeBlob } from "node:buffer"
import { createRequire } from "node:module"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { zipSync, strToU8, strFromU8, unzipSync } from "fflate"
import { afterEach, expect, it, vi } from "vitest"
import { buildProjectPackage, parseProjectPackage } from "../domain/projectPackages"
import { browserProjectArchive, forgetBrowserProject, openBrowserProjectArchive, rememberBrowserProjectSource, saveBrowserProject } from "./browserProjectDocuments"
import { downloadData } from "./browserDownloads"
import type { SourceParseResult } from "../domain/sourceParseTypes"

vi.mock("./browserDownloads", () => ({ downloadData: vi.fn() }))

const { ProjectDocuments } = createRequire(import.meta.url)("../../electron/project-documents.cjs")
const ids = new Set<string>()
afterEach(() => { ids.forEach(forgetBrowserProject); ids.clear() })

function projectContent() {
  ids.add("browser-study")
  const coordinatePreview = { atomCount: 1, has3d: true, elements: ["Ni"], previewKind: "text", atoms: [{ element: "Ni", x: 1, y: 2, z: 3 }] }
  const parse: SourceParseResult = {
    label: "Ni", sourceKind: "Gaussian", formula: "Ni", kind: "intermediate", method: "B3LYP", solvent: "water",
    energyGas: -100, energySolution: -100.1, energyUnit: "hartree", parsed: true, parserId: "cclib", parserVersion: "test",
    objectCount: 2, warnings: [], coordinatePreview,
    candidates: [null, coordinatePreview].map((preview, index) => ({
      candidateId: "same-id", objectIndex: index + 5, label: `Ni-${index}`, formula: "Ni", charge: 0, spinMultiplicity: 1,
      method: "B3LYP", energyGas: -100 - index, energySolution: null, energyUnit: "hartree", coordinatePreview: preview,
      roleHint: "final", warnings: [],
    })),
  }
  return JSON.stringify(buildProjectPackage({ id: "browser-study", label: "Ni", meta: "open" }, [{
    id: "raw", name: "Ni.log", size: 7, kind: "Gaussian", status: "parsed", preview: "", parse,
  }], [{
    id: "canvas", label: "Path", nodes: [], edges: [], barriers: [],
    viewport: { x: 0, y: 0, zoom: 1 }, selectedNodeIds: [], selectedEdgeIds: [], selectedBarrierIds: [],
  }], { activeCanvasId: "canvas", energySettings: { baselineNodeId: null, energySource: "gas" } }))
}

function archiveFile(bytes: Uint8Array) {
  const buffer = new Uint8Array(bytes).buffer
  const file = new File([buffer], "Ni.rxncanvas")
  Object.defineProperty(file, "arrayBuffer", { value: async () => buffer })
  return file
}

it("roundtrips complete source bytes and settings between browser and desktop documents", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-browser-document-"))
  try {
    const content = projectContent()
    const raw = new Uint8Array([0, 255, 65, 13, 10, 66, 67])
    rememberBrowserProjectSource("browser-study", "raw", new NodeBlob([raw]) as unknown as Blob)
    const archive = await browserProjectArchive(content)
    const archived = JSON.parse(strFromU8(unzipSync(archive.bytes)[".rxncanvas/project.json"]))
    expect(archived.files[0].parse.coordinatePreview).toEqual({ candidateIndex: 1 })
    const filePath = path.join(root, "Ni.rxncanvas")
    await fs.writeFile(filePath, archive.bytes)
    const desktop = new ProjectDocuments(path.join(root, "desktop"))
    const opened = await desktop.open(filePath)
    const project = parseProjectPackage(opened.content)!
    expect([...await fs.readFile(path.join(opened.projectDirectory, project.files[0].storedPath!))]).toEqual([...raw])
    expect(project.energySettings?.energySource).toBe("gas")
    expect(project.files[0].parse).toEqual(parseProjectPackage(content)!.files[0].parse)
    const saved = await desktop.save(opened.content)
    expect(JSON.parse(saved.content).files[0].parse.coordinatePreview).toEqual({ candidateIndex: 1 })
    const reopenedContent = await openBrowserProjectArchive(archiveFile(await fs.readFile(filePath)))
    expect(JSON.parse(reopenedContent).files[0].parse.coordinatePreview).toEqual({ candidateIndex: 1 })
    const reopened = parseProjectPackage(reopenedContent)!
    ids.add(reopened.project.id)
    expect(reopened.files[0].name).toBe("Ni.log")
    expect(reopened.project.id).not.toBe("browser-study")
    expect(reopened.files[0].parse).toEqual(project.files[0].parse)
    await expect(browserProjectArchive(JSON.stringify(reopened))).resolves.toHaveProperty("bytes")
    await desktop.dispose()
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

it("refuses to label a metadata-only snapshot as a complete saved project", async () => {
  await expect(browserProjectArchive(projectContent())).rejects.toThrow("Ni.log")
})

it("browser Save downloads a complete archive without relying on a native file picker", async () => {
  const content = projectContent()
  rememberBrowserProjectSource("browser-study", "raw", new NodeBlob(["raw log"]) as unknown as Blob)
  const result = await saveBrowserProject(content, "Ni.rxncanvas")
  expect(result.canceled).toBe(false)
  expect(downloadData).toHaveBeenCalledWith("Ni.rxncanvas", expect.any(Uint8Array), "application/zip")
  expect(parseProjectPackage(result.content)?.files[0].storedPath).toMatch(/^sources\//)
})

it("rejects missing original files and unsafe archive paths before registering the project", async () => {
  const content = projectContent()
  const missing = zipSync({ ".rxncanvas/project.json": strToU8(content) })
  await expect(openBrowserProjectArchive(archiveFile(missing))).rejects.toThrow("missing")
  const traversal = zipSync({ "../outside": strToU8("bad"), ".rxncanvas/project.json": strToU8(content) })
  await expect(openBrowserProjectArchive(archiveFile(traversal))).rejects.toThrow("unsafe")
})
