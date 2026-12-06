const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const assert = require("node:assert/strict")
const { getEngineStatus, runEngineRequest, shutdownEngineWorkers } = require("./engine-bridge.cjs")
const { ProjectDocuments } = require("./project-documents.cjs")
const { graphRows, sourceRows, diffRows } = require("../shared/project-rows.mjs")
const projectStateFile = path.join(".rxncanvas", "project.json")
const {
  loadRecentProjects,
  loadRecentProjectsState,
  saveRecentProjects,
  saveRecentProjectsState,
  recordRecentProject,
  recordRecentProjectState,
  removeRecentProject,
  removeRecentProjectState,
  recentProjectLabel,
} = require("./recent-projects.cjs")

const requiredFiles = [
  path.join(__dirname, "main.cjs"),
  path.join(__dirname, "preload.cjs"),
  path.join(__dirname, "engine-bridge.cjs"),
  path.join(__dirname, "project-database-worker.cjs"),
  path.join(__dirname, "..", "dist", "index.html"),
]
const fixtureDirectory = path.resolve(__dirname, "../../tests/fixtures")

async function main() {
  for (const file of requiredFiles) {
    if (!fs.existsSync(file)) {
      throw new Error(`Missing Electron desktop file: ${file}`)
    }
  }

  await verifyRecentProjectsStore()
  await verifySQLiteDocument()
  await verifyLocalEngineFailureMode()
  await verifyLocalEngineParserCoverage()

  const status = await getEngineStatus({ timeoutMs: 5000 })
  if (!status.ok || status.data?.status !== "ready") {
    throw new Error(`RxnCanvas local engine smoke failed: ${JSON.stringify(status)}`)
  }
  for (const capability of ["import.preview", "import.register_selection", "import.register_all", "project.validate", "project.open", "project.save"]) {
    if (!status.data.capabilities?.includes(capability)) {
      throw new Error(`RxnCanvas local engine missing ${capability}: ${JSON.stringify(status)}`)
    }
  }

  const previewFile = {
    id: "smoke-log",
    name: "gaussian-water.log",
    sourcePath: path.join(fixtureDirectory, "gaussian-water.log"),
  }
  const preview = await runEngineRequest({
    command: "import.preview",
    files: [previewFile],
  }, { timeoutMs: 5000 })
  const smokeParse = preview.data?.files?.[0]?.parse
  if (
    !preview.ok
    || smokeParse?.sourceKind !== "Gaussian"
    || smokeParse?.parserId !== "gaussian-log-cclib+rxncanvas-text-full-file"
    || smokeParse?.parseScope !== "full-file"
    || smokeParse?.objectCount !== 1
    || !Array.isArray(smokeParse?.candidates)
    || smokeParse.candidates.length !== 1
  ) {
    throw new Error(`RxnCanvas import.preview smoke failed: ${JSON.stringify(preview)}`)
  }
  const sourceWithParse = {
    ...previewFile,
    parse: smokeParse,
  }
  const registeredSelection = await runEngineRequest({
    command: "import.register_selection",
    files: [sourceWithParse],
    selections: [{
      fileId: previewFile.id,
      objectIndices: [0],
    }],
  }, { timeoutMs: 5000 })
  if (
    !registeredSelection.ok
    || registeredSelection.data?.registeredObjects?.length !== 1
    || registeredSelection.data.registeredObjects[0]?.sourceCandidateId !== smokeParse.candidates[0].candidateId
  ) {
    throw new Error(`RxnCanvas import.register_selection smoke failed: ${JSON.stringify(registeredSelection)}`)
  }
  const registeredAll = await runEngineRequest({
    command: "import.register_all",
    files: [sourceWithParse],
  }, { timeoutMs: 5000 })
  if (
    !registeredAll.ok
    || registeredAll.data?.registeredObjects?.length !== smokeParse.objectCount
    || registeredAll.data.files?.[0]?.registeredObjectIds?.length !== smokeParse.objectCount
  ) {
    throw new Error(`RxnCanvas import.register_all smoke failed: ${JSON.stringify(registeredAll)}`)
  }
  await verifyEngineProjectCommands()

  console.log("Electron desktop smoke files present")
  console.log("Electron recent projects store ready")
  console.log("Electron SQLite document store ready")
  console.log("RxnCanvas local engine failure path ready")
  console.log("RxnCanvas local parser coverage ready")
  console.log("RxnCanvas project engine commands ready")
  console.log("RxnCanvas import.preview ready")
  console.log("RxnCanvas import.register ready")
  console.log(`RxnCanvas local engine ready: ${status.data.engineVersion}`)
}

async function verifyLocalEngineFailureMode() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-engine-unavailable-"))
  const enginePath = path.join(tempDir, "missing-engine")
  const previousCommand = process.env.RXNCANVAS_ENGINE_COMMAND
  try {
    process.env.RXNCANVAS_ENGINE_COMMAND = enginePath
    const response = await runEngineRequest({ command: "engine.status" }, { timeoutMs: 1000 })
    if (response.ok || response.error?.code !== "engine_unavailable") {
      throw new Error(`RxnCanvas local engine unavailable smoke failed: ${JSON.stringify(response)}`)
    }
  } finally {
    if (previousCommand === undefined) {
      delete process.env.RXNCANVAS_ENGINE_COMMAND
    } else {
      process.env.RXNCANVAS_ENGINE_COMMAND = previousCommand
    }
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

async function verifyLocalEngineParserCoverage() {
  const fixtures = [
    ["gaussian-water.log", "Gaussian", -76.431, 3],
    ["orca-water.out", "ORCA", -76.34567890, 3],
    ["h2.xyz", "XYZ", -0.05512398326348249, 2],
    ["ase-h2.xyz", "extxyz", -0.05512398326348249, 2],
    ["path.xyz", "XYZ", -11, 2],
  ]
  for (const [name, sourceKind, energy, atomCount] of fixtures) {
    const result = await runEngineRequest({
      command: "import.preview",
      files: [{ name, sourcePath: path.join(fixtureDirectory, name) }],
    }, { timeoutMs: 5000 })
    assert.equal(result.ok, true, JSON.stringify(result))
    const parse = result.data.files[0].parse
    assert.equal(parse.parsed, true, JSON.stringify(parse))
    assert.equal(parse.parseScope, "full-file")
    assert.equal(parse.sourceKind, sourceKind)
    assert.ok(Math.abs(parse.energyGas - energy) < 1e-12)
    assert.equal(parse.coordinatePreview.atomCount, atomCount)
    if (sourceKind === "Gaussian" || sourceKind === "ORCA") {
      assert.ok(parse.parserId.includes("cclib"))
      assert.equal(parse.candidates[0].charge, 0)
      assert.equal(parse.candidates[0].spinMultiplicity, 1)
      assert.equal(parse.coordinatePreview.atoms[0].element, "O")
    }
    if (name === "path.xyz") assert.deepEqual(parse.candidates.map((candidate) => candidate.label), ["path frame 1", "path frame 2"])
    if (sourceKind === "extxyz") assert.ok(parse.warnings.some((warning) => warning.code === "unit_assumed"))
  }
  const invalidSource = await runEngineRequest({
    command: "import.preview",
    files: [{ name: "invalid.xyz", sourcePath: path.join(fixtureDirectory, "invalid.xyz") }],
  })
  assert.equal(invalidSource.data.files[0].parse.parsed, false)
  assert.equal(invalidSource.data.files[0].parse.warnings[0].code, "parse_failed")
  const previewOnly = await runEngineRequest({
    command: "import.preview",
    files: [{ name: "missing.log", preview: "SCF Done: E(RB3LYP) = -100.0 A.U." }],
  })
  assert.equal(previewOnly.data.files[0].parse.parsed, false)
  assert.equal(previewOnly.data.files[0].parse.warnings[0].code, "full_file_required")

  const invalidProject = await runEngineRequest({
    command: "project.validate",
    content: badProjectReferenceContent(),
  }, { timeoutMs: 5000 })
  assertProjectReferenceValidation(invalidProject, "RxnCanvas local project reference validation smoke failed")
}

async function verifyRecentProjectsStore() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-recent-"))
  try {
    const storePath = path.join(tempDir, "recent-projects.json")
    const firstProject = path.join(tempDir, "alpha-study.rxncanvas.json")
    const secondProject = path.join(tempDir, "beta-study.rxncanvas.json")
    let projectPaths = recordRecentProject([], firstProject)
    projectPaths = recordRecentProject(projectPaths, secondProject)
    projectPaths = recordRecentProject(projectPaths, firstProject)

    if (projectPaths[0] !== firstProject || projectPaths[1] !== secondProject) {
      throw new Error(`Recent project ordering failed: ${JSON.stringify(projectPaths)}`)
    }

    await saveRecentProjects(storePath, projectPaths)
    const loadedPaths = await loadRecentProjects(storePath)
    if (JSON.stringify(loadedPaths) !== JSON.stringify(projectPaths)) {
      throw new Error(`Recent project persistence failed: ${JSON.stringify(loadedPaths)}`)
    }
    const loadedState = await loadRecentProjectsState(storePath)
    if (loadedState.activeProjectPath !== firstProject) {
      throw new Error(`Recent active project fallback failed: ${JSON.stringify(loadedState)}`)
    }

    const activeStorePath = path.join(tempDir, "recent-projects-active.json")
    let projectState = recordRecentProjectState({ projectPaths: [], activeProjectPath: null }, firstProject)
    projectState = recordRecentProjectState(projectState, secondProject)
    projectState = recordRecentProjectState(projectState, firstProject)
    await saveRecentProjectsState(activeStorePath, projectState)
    const reloadedState = await loadRecentProjectsState(activeStorePath)
    if (reloadedState.activeProjectPath !== firstProject || reloadedState.projectPaths[0] !== firstProject) {
      throw new Error(`Recent active project persistence failed: ${JSON.stringify(reloadedState)}`)
    }

    const remainingPaths = removeRecentProject(loadedPaths, firstProject)
    if (remainingPaths.includes(firstProject) || remainingPaths[0] !== secondProject) {
      throw new Error(`Recent project removal failed: ${JSON.stringify(remainingPaths)}`)
    }
    const remainingState = removeRecentProjectState(reloadedState, firstProject)
    if (remainingState.activeProjectPath !== secondProject || remainingState.projectPaths.includes(firstProject)) {
      throw new Error(`Recent active project removal failed: ${JSON.stringify(remainingState)}`)
    }

    if (recentProjectLabel(firstProject) !== "alpha study") {
      throw new Error(`Recent project label failed: ${recentProjectLabel(firstProject)}`)
    }
    if (recentProjectLabel(path.join(tempDir, "gamma-study.rxncanvas")) !== "gamma study") {
      throw new Error("Recent .rxncanvas project label failed")
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

async function verifySQLiteDocument() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-sqlite-smoke-"))
  const documents = new ProjectDocuments(path.join(root, "session"))
  try {
    const state = { project: { id: "smoke", label: "Smoke" }, activeCanvasId: "canvas", canvases: [{ id: "canvas", label: "Path", nodes: [], edges: [], barriers: [], viewport: { x: 0, y: 0, zoom: 1 } }] }
    await documents.create("smoke", { tables: diffRows(undefined, graphRows(state)), sources: [], images: [] })
    const raw = Buffer.from([0, 255, 13, 10, 65])
    const sourcePath = path.join(root, "original.log")
    fs.writeFileSync(sourcePath, raw)
    const pending = await documents.request("smoke", "stageBytes", { filePath: sourcePath })
    const source = { id: "source", name: "original.log", kind: "Gaussian", status: "ready", size: raw.length, checksum: pending.checksum }
    await documents.request("smoke", "stageRows", { token: pending.token, rows: sourceRows(source).rows })
    const saved = await documents.save("smoke", { tables: {}, sources: [{ id: "source", sha256: pending.checksum.slice(7), position: 0 }], images: [] }, 0, path.join(root, "Smoke.rxncanvas"))
    assert.equal(saved.error, undefined)
    await documents.forget("smoke")
    const opened = await documents.open(saved.filePath)
    const extracted = await documents.request(opened.projectId, "materialize", { sourceId: "source", sha256: pending.checksum.slice(7) })
    assert.deepEqual(fs.readFileSync(extracted.filePath), raw)
  } finally {
    await documents.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  }
}

async function verifyEngineProjectCommands() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rxncanvas-engine-project-"))
  try {
    const projectPath = path.join(tempDir, "Engine Study")
    const projectContent = JSON.stringify({
      schemaVersion: 2,
      packageKind: "rxncanvas-project",
      project: { id: "engine-study", label: "Engine Study", meta: "open" },
      files: [{
        id: "file-1",
        name: "engine.log",
        kind: "Gaussian",
        size: 31,
        status: "parsed",
        preview: "SCF Done: E(RwB97XD) = -100.0",
        sourcePath: "/tmp/session-only.log",
        storedPath: "sources/01-file-1-engine.log",
      }],
      canvases: [{
        id: "canvas-1",
        label: "画布 1",
        nodes: [{
          id: "node-1",
          label: "Engine TS",
          formula: "C2H4",
          kind: "transition",
          method: "wB97X-D",
          solvent: "Toluene",
          energyGas: -100,
          energySolution: -99.8,
          energyUnit: "hartree",
          sourceStatus: "parsed",
          sourceFileId: "file-1",
          sourceCandidateId: "candidate-1-engine-ts",
          sourceObjectIndex: 0,
          parserId: "gaussian-log-text-preview",
          parserVersion: "0.2.1",
          position: { x: 0, y: 0 },
        }],
        edges: [],
        barriers: [],
        viewport: { x: 0, y: 0, zoom: 1 },
        selectedNodeIds: ["node-1"],
        selectedEdgeIds: [],
        selectedBarrierIds: [],
      }],
      activeCanvasId: "canvas-1",
      importLedger: {
        schemaVersion: 1,
        entries: [{
          id: "import-file-1-candidate-1-engine-ts",
          fileId: "file-1",
          sourceName: "engine.log",
          sourceKind: "Gaussian",
          status: "registered",
          parserId: "gaussian-log-text-preview",
          parserVersion: "0.2.1",
          candidateId: "candidate-1-engine-ts",
          objectIndex: 0,
          registeredNodeIds: ["node-1"],
          warningCodes: [],
        }],
      },
      savedAt: "2026-06-14T00:00:00.000Z",
    })

    const validation = await runEngineRequest({
      command: "project.validate",
      content: projectContent,
    }, { timeoutMs: 5000 })
    if (
      !validation.ok
      || !validation.data?.valid
      || validation.data.summary?.nodeCount !== 1
      || validation.data.summary?.importLedgerEntryCount !== 1
    ) {
      throw new Error(`RxnCanvas project.validate smoke failed: ${JSON.stringify(validation)}`)
    }

    const invalidProject = await runEngineRequest({
      command: "project.validate",
      content: badProjectReferenceContent(),
    }, { timeoutMs: 5000 })
    assertProjectReferenceValidation(invalidProject, "RxnCanvas project reference validation smoke failed")

    fs.mkdirSync(path.join(projectPath, "sources"), { recursive: true })
    fs.writeFileSync(path.join(projectPath, "sources", "01-file-1-engine.log"), "complete engine source", "utf8")
    const saved = await runEngineRequest({
      command: "project.save",
      projectPath,
      content: projectContent,
    }, { timeoutMs: 5000 })
    if (!saved.ok || !fs.existsSync(path.join(projectPath, projectStateFile))) {
      throw new Error(`RxnCanvas project.save smoke failed: ${JSON.stringify(saved)}`)
    }
    if (saved.data.content.includes("sourcePath")) {
      throw new Error("RxnCanvas project.save leaked session sourcePath")
    }
    const savedPackage = JSON.parse(saved.data.content)
    const storedPath = savedPackage.files?.[0]?.storedPath
    if (!storedPath || !savedPackage.files?.[0]?.checksum?.startsWith("sha256:")) {
      throw new Error(`RxnCanvas project.save did not persist source checksum: ${saved.data.content}`)
    }
    if (savedPackage.importLedger?.entries?.[0]?.registeredNodeIds?.[0] !== "node-1") {
      throw new Error(`RxnCanvas project.save did not persist import ledger: ${saved.data.content}`)
    }

    const opened = await runEngineRequest({
      command: "project.open",
      projectPath,
    }, { timeoutMs: 5000 })
    if (!opened.ok || !opened.data?.validation?.valid || opened.data.validation.summary?.projectId !== "engine-study") {
      throw new Error(`RxnCanvas project.open smoke failed: ${JSON.stringify(opened)}`)
    }

    fs.writeFileSync(path.join(projectPath, storedPath), "changed", "utf8")
    const changedSource = await runEngineRequest({
      command: "project.open",
      projectPath,
    }, { timeoutMs: 5000 })
    const changedSourceCodes = new Set(changedSource.data?.validation?.issues?.map((issue) => issue.code) || [])
    if (!changedSource.ok || !changedSourceCodes.has("source_checksum_mismatch")) {
      throw new Error(`RxnCanvas source checksum validation smoke failed: ${JSON.stringify(changedSource)}`)
    }

    const exportArtifactPath = path.join(projectPath, "exports", "rxncanvas-profile.png")
    fs.writeFileSync(exportArtifactPath, "png-bytes", "utf8")
    fs.writeFileSync(path.join(projectPath, "exports", "manifest.json"), `${JSON.stringify({
      schemaVersion: 1,
      packageKind: "rxncanvas-export-artifacts",
      artifacts: [{
        id: "artifact-rxncanvas-profile",
        fileName: "rxncanvas-profile.png",
        path: "exports/rxncanvas-profile.png",
        mimeType: "image/png",
        size: 9,
        checksum: `sha256:${"0".repeat(64)}`,
      }],
    }, null, 2)}\n`, "utf8")
    const changedExport = await runEngineRequest({
      command: "project.open",
      projectPath,
    }, { timeoutMs: 5000 })
    const changedExportCodes = new Set(changedExport.data?.validation?.issues?.map((issue) => issue.code) || [])
    if (!changedExport.ok || !changedExportCodes.has("artifact_checksum_mismatch")) {
      throw new Error(`RxnCanvas export checksum validation smoke failed: ${JSON.stringify(changedExport)}`)
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

function badProjectReferenceContent() {
  return JSON.stringify({
    schemaVersion: 2,
    packageKind: "rxncanvas-project",
    project: { id: "bad-project", label: "Bad Project", meta: "open" },
    files: [
      {
        id: "file-1",
        name: "engine.log",
        kind: "Gaussian",
        size: 31,
        status: "parsed",
        preview: "SCF Done: E(RwB97XD) = -100.0",
      },
      {
        id: "file-1",
        name: "duplicate.log",
        kind: "Gaussian",
        size: -1,
        status: "archived",
        preview: "",
      },
    ],
    canvases: [{
      id: "canvas-1",
      label: "画布 1",
      nodes: [
        {
          id: "node-1",
          label: "Broken TS",
          formula: "C2H4",
          kind: "transition",
          method: "wB97X-D",
          solvent: "Toluene",
          energyGas: "bad",
          energySolution: -99.8,
          energyUnit: "eV",
          sourceStatus: "parsed",
          sourceFileId: "missing-file",
          sourceObjectIndex: -1,
          position: { x: 0, y: "bad" },
        },
        {
          id: "node-1",
          label: "Duplicate",
          formula: "C2H4",
          kind: "intermediate",
          method: "wB97X-D",
          solvent: "Toluene",
          energyGas: -100,
          energySolution: -99.8,
          energyUnit: "hartree",
          position: { x: 10, y: 20 },
        },
      ],
      edges: [
        { id: "edge-1", sourceId: "node-1", targetId: "ghost-node", label: "step" },
        { id: "edge-1", sourceId: "", targetId: "node-1", label: "broken" },
        { id: "edge-self", sourceId: "node-1", targetId: "node-1", label: "loop" },
      ],
      barriers: [],
      viewport: { x: 0, y: 0, zoom: 1 },
      selectedNodeIds: ["node-1"],
      selectedEdgeIds: [],
      selectedBarrierIds: [],
    }],
    activeCanvasId: "canvas-1",
    savedAt: "2026-06-14T00:00:00.000Z",
  })
}

function assertProjectReferenceValidation(validation, message) {
  const codes = new Set(validation.data?.issues?.map((issue) => issue.code) || [])
  const expectedCodes = [
    "duplicate_file_id",
    "invalid_file_size",
    "unknown_file_status",
    "duplicate_node_id",
    "invalid_energy_unit",
    "invalid_node_energy",
    "invalid_node_position",
    "node_missing_source_file",
    "invalid_source_object_index",
    "edge_missing_node",
    "duplicate_edge_id",
    "invalid_edge_endpoint",
    "self_edge",
  ]
  if (!validation.ok || validation.data?.valid !== false || !expectedCodes.every((code) => codes.has(code))) {
    throw new Error(`${message}: ${JSON.stringify(validation)}`)
  }
}

main().finally(() => shutdownEngineWorkers()).catch((error) => {
  console.error(error)
  process.exit(1)
})
