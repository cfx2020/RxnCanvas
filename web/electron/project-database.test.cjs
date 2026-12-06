const assert = require("node:assert/strict")
const { test } = require("node:test")
const fs = require("node:fs/promises")
const os = require("node:os")
const path = require("node:path")
const { ProjectDatabase, validateSnapshot, hashBytes } = require("./project-database.cjs")
const { fileVersion, publishDatabase, copyDocument } = require("./project-publication.cjs")
const { graphRows, sourceRows, diffRows, decodeOverview, assignPositions, GRAPH_TABLES } = require("../shared/project-rows.mjs")

function project() {
  return {
    project: { id: "p1", label: "Study", meta: "" },
    activeCanvasId: "c1", energySettings: { energySource: "gas" },
    canvases: [{
      id: "c1", label: "Path", viewport: { x: 7, y: 8, zoom: 1.2 },
      selectedNodeIds: ["n1"], selectedEdgeIds: [], selectedBarrierIds: [],
      nodes: [{
        id: "n1", label: "TS", formula: "H2", kind: "transition", method: "B3LYP", solvent: "THF",
        energyGas: -1.23456789123456, energySolution: -1.2, energyUnit: "hartree", sourceFileId: "s1",
        position: { x: 21, y: -32 }, coefficient: 2, energyReference: true, energyTable: { egasHartree: -1.23456789123456, standardStateCorrectionHartree: 0.003019 },
        corrections: [{ id: "correction", value: -2.3, kind: "manual", unit: "kcal/mol", note: "reference" }],
        manualStructureMolfile: "a molfile",
      }], edges: [], barriers: [], annotations: [{ id: "label", type: "text", text: "中文 label", position: { x: 1, y: 2 } }],
    }],
  }
}

function source(bytes) {
  const preview = {
    atomCount: 2, has3d: true, elements: ["H"], previewKind: "text",
    atoms: [{ element: "H", x: 0, y: 0.125, z: -0.25 }, { element: "H", x: 1, y: 0, z: 0 }],
    vibrationModes: [{ modeId: "m1", modeIndex: 0, frequencyCm1: -123.456, kind: "imaginary", source: "cclib",
      displacements: [{ atomIndex: 0, dx: 0.1, dy: 0.2, dz: 0.3 }, { atomIndex: 1, dx: -0.1, dy: -0.2, dz: -0.3 }] }],
  }
  return { id: "s1", name: "原始.log", kind: "Gaussian", size: bytes.length, status: "parsed", preview: "", checksum: `sha256:${hashBytes(bytes)}`,
    parse: { label: "H2", sourceKind: "Gaussian", formula: "H2", kind: "transition", method: "B3LYP", solvent: "THF",
      energyGas: -1.23456789123456, energySolution: null, energyUnit: "hartree", parsed: true, parserId: "gaussian", parserVersion: "1",
      objectCount: 1, warnings: [], parseScope: "full-file", coordinatePreview: preview,
      candidates: [{ candidateId: "duplicate-ok", objectIndex: 0, label: "H2", formula: "H2", charge: 0, spinMultiplicity: 1, method: "B3LYP",
        energyGas: -1.23456789123456, energySolution: null, energyUnit: "hartree", coordinatePreview: preview, roleHint: "transition", warnings: [] }],
    } }
}

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-sqlite-test-"))
  await fs.mkdir(path.join(directory, "session"))
  const database = new ProjectDatabase(path.join(directory, "session"))
  t.after(async () => { database.close(); await fs.rm(directory, { recursive: true, force: true }) })
  const bytes = Buffer.concat([Buffer.from("Gaussian original\r\n".repeat(300)), Buffer.from([0, 255, 128])])
  const file = source(bytes)
  const original = path.join(directory, file.name)
  await fs.writeFile(original, bytes)
  const pending = await database.stageBytes(original)
  await database.stageRows(pending.token, sourceRows(file).rows)
  const state = project()
  const rows = graphRows(state)
  const sources = [{ id: file.id, sha256: file.checksum.slice(7), position: 0 }]
  database.apply({ tables: diffRows(undefined, rows), sources, images: [] })
  return { directory, database, bytes, file, state, rows, sources }
}

test("normalized rows preserve scientific fields and original bytes through a closed snapshot", async t => {
  const f = await fixture(t)
  const overview = f.database.overview()
  assert.equal(overview.structures.length, 1)
  assert.equal("structure_atoms" in overview, false)
  const details = f.database.details(f.sources, ["atoms", "modes", "displacements"])
  const decoded = decodeOverview(overview, "new-session", details)
  assert.equal(decoded.canvases[0].nodes[0].energyGas, f.state.canvases[0].nodes[0].energyGas)
  assert.deepEqual(decoded.files[0].parse.coordinatePreview.atoms, f.file.parse.coordinatePreview.atoms)
  assert.deepEqual(decoded.files[0].parse.coordinatePreview.vibrationModes[0].displacements, f.file.parse.coordinatePreview.vibrationModes[0].displacements)
  assert.equal(decoded.canvases[0].nodes[0].corrections[0].note, "reference")
  const output = path.join(f.directory, "Study.rxncanvas")
  await publishDatabase(f.database.db, output, null, validateSnapshot)
  assert.deepEqual((await fs.readdir(f.directory)).filter(name => /-(wal|shm|journal)$/.test(name)), [])
  const next = path.join(f.directory, "reopen")
  await fs.mkdir(next)
  await copyDocument(output, path.join(next, "working.sqlite"))
  const reopened = new ProjectDatabase(next, { existing: true })
  try {
    const materialized = await reopened.materialize("s1", f.sources[0].sha256)
    assert.deepEqual(await fs.readFile(materialized.filePath), f.bytes)
    assert.equal((await fs.stat(materialized.filePath)).mode & 0o222, 0)
    await fs.rm(output)
    assert.deepEqual(await fs.readFile((await reopened.materialize("s1", f.sources[0].sha256)).filePath), f.bytes)
  } finally { reopened.close() }
})

test("row diffs preserve ordering without rewriting following nodes and reject invalid values", () => {
  const state = project()
  const node = state.canvases[0].nodes[0]
  state.canvases[0].nodes = [node, { ...node, id: "n2" }, { ...node, id: "n3" }]
  const before = graphRows(state)
  state.canvases[0].nodes.splice(1, 1)
  const after = graphRows(state, before)
  assert.deepEqual(diffRows(before, after).nodes, { upsert: [], delete: [["c1", "n2"]] })
  assert.equal(diffRows(after, graphRows(state, after)).nodes, undefined)
  state.canvases[0].nodes.push(node)
  assert.throws(() => graphRows(state), /Duplicate/)
  state.canvases[0].nodes = [{ ...node, energyGas: Infinity }]
  assert.throws(() => graphRows(state), /Invalid value/)
  assert.deepEqual([...assignPositions(new Map([["a", 1], ["b", 1 + Number.EPSILON]]), ["a", "new", "b"]).values()], [0, 1, 2])
})

test("graph-only save retains unloaded details and frozen source versions during later imports", async t => {
  const f = await fixture(t)
  const originalDetails = f.database.details(f.sources, ["atoms", "modes", "displacements"])
  const replacement = Buffer.from("a later import")
  const filePath = path.join(f.directory, "replacement.log")
  await fs.writeFile(filePath, replacement)
  const pending = await f.database.stageBytes(filePath)
  await f.database.stageRows(pending.token, sourceRows(source(replacement)).rows)
  f.state.canvases[0].nodes[0].position.x = 99
  const next = graphRows(f.state, f.rows)
  f.database.apply({ tables: diffRows(f.rows, next), sources: f.sources, images: [] })
  assert.deepEqual(f.database.details(f.sources, ["atoms", "modes", "displacements"]), originalDetails)
  assert.deepEqual(await fs.readFile((await f.database.materialize("s1", f.sources[0].sha256)).filePath), f.bytes)
  assert.throws(() => f.database.apply({ tables: { structure_atoms: { upsert: [], delete: [] } }, sources: f.sources, images: [] }), /cannot be changed/)
})

test("failed publication can retry and external replacement cannot overwrite the edited session", async t => {
  const f = await fixture(t)
  const target = path.join(f.directory, "Study.rxncanvas")
  const baseline = await publishDatabase(f.database.db, target, null, validateSnapshot)
  f.state.project.label = "edited locally"
  const next = graphRows(f.state, f.rows)
  f.database.apply({ tables: diffRows(f.rows, next), sources: f.sources, images: [] })
  await assert.rejects(publishDatabase(f.database.db, target, baseline, () => { throw new Error("validation failure") }), /validation failure/)
  assert.deepEqual(await fileVersion(target), baseline)
  await publishDatabase(f.database.db, target, baseline, validateSnapshot)
  const saved = await fileVersion(target)
  await fs.writeFile(target, "other version")
  await assert.rejects(publishDatabase(f.database.db, target, saved, validateSnapshot), { code: "document_conflict" })
  assert.equal(await fs.readFile(target, "utf8"), "other version")
  const copy = path.join(f.directory, "Preserved.rxncanvas")
  await publishDatabase(f.database.db, copy, null, validateSnapshot)
  validateSnapshot(copy)
  assert.equal(f.database.overview().project.label, "edited locally")
  await fs.writeFile(copy + "-wal", "unrecognized journal")
  await assert.rejects(copyDocument(copy, path.join(f.directory, "blocked.sqlite")), { code: "document_needs_recovery" })
})

test("missing images and failed source staging roll back without losing previous data", async t => {
  const f = await fixture(t)
  const bytes = Buffer.from("new source")
  const original = path.join(f.directory, "new.log")
  await fs.writeFile(original, bytes)
  const pending = await f.database.stageBytes(original)
  const badRows = sourceRows(source(bytes)).rows
  badRows.source_parses[0].source_id = "another-source"
  await assert.rejects(f.database.stageRows(pending.token, badRows), /another source/)
  assert.deepEqual(await fs.readFile((await f.database.materialize("s1", f.sources[0].sha256)).filePath), f.bytes)
  f.state.canvases[0].annotations = [{ id: "image", type: "image", imageFile: "images/missing.png", imageMediaType: "image/png", position: { x: 1, y: 2 }, width: 10, height: 10 }]
  assert.throws(() => f.database.apply({ tables: diffRows(f.rows, graphRows(f.state, f.rows)), sources: f.sources, images: [] }), /FOREIGN KEY/)
  assert.equal(f.database.overview().annotations[0].text, "中文 label")
})

test("comparison annotations persist per canvas and surface while sharing deduplicated image blobs safely", async t => {
  const f = await fixture(t)
  const sharedBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4])
  const sharedImageFile = `images/${hashBytes(sharedBytes)}.png`
  f.state.canvases.push({
    id: "c2", label: "Alt", viewport: { x: 0, y: 0, zoom: 1 },
    selectedNodeIds: [], selectedEdgeIds: [], selectedBarrierIds: [],
    nodes: [], edges: [], barriers: [],
    annotations: [{ id: "c2-canvas-note", type: "text", text: "Canvas 2 only", position: { x: 10, y: 20 } }],
    comparisonAnnotations: [{ id: "c2-cmp-note", type: "text", text: "Comparison 2 only", position: { x: 30, y: 40 } }],
  })
  f.state.canvases[0].annotations = [
    { id: "shared-id", type: "text", text: "Canvas note", position: { x: 11, y: 22 } },
    { id: "canvas-img", type: "image", imageFile: sharedImageFile, imageMediaType: "image/png", name: "shared.png", position: { x: 50, y: 60 }, width: 120, height: 80 },
  ]
  f.state.canvases[0].comparisonAnnotations = [
    { id: "shared-id", type: "text", text: "Comparison note", position: { x: 111, y: 222 } },
    { id: "cmp-img", type: "image", imageFile: sharedImageFile, imageMediaType: "image/png", name: "shared.png", position: { x: 150, y: 160 }, width: 120, height: 80 },
  ]
  let rows = graphRows(f.state, f.rows)
  f.database.apply({ tables: diffRows(f.rows, rows), sources: f.sources, images: [{ name: sharedImageFile, bytes: sharedBytes }] })

  const output = path.join(f.directory, "Comparison.rxncanvas")
  await publishDatabase(f.database.db, output, null, validateSnapshot)
  const nextDir = path.join(f.directory, "reopen-cmp")
  await fs.mkdir(nextDir)
  await copyDocument(output, path.join(nextDir, "working.sqlite"))
  const reopened = new ProjectDatabase(nextDir, { existing: true })
  try {
    const decoded = decodeOverview(reopened.overview(), "reopened")
    assert.deepEqual(decoded.canvases[0].annotations.map(a => [a.id, a.type, a.position]), [
      ["shared-id", "text", { x: 11, y: 22 }],
      ["canvas-img", "image", { x: 50, y: 60 }],
    ])
    assert.deepEqual(decoded.canvases[0].comparisonAnnotations.map(a => [a.id, a.type, a.position]), [
      ["shared-id", "text", { x: 111, y: 222 }],
      ["cmp-img", "image", { x: 150, y: 160 }],
    ])
    assert.equal(decoded.canvases[1].annotations[0].text, "Canvas 2 only")
    assert.equal(decoded.canvases[1].comparisonAnnotations[0].text, "Comparison 2 only")
    assert.deepEqual(await reopened.readImage(sharedImageFile), sharedBytes)
  } finally { reopened.close() }

  // Deleting the shared image from comparison keeps sqlar intact for canvas.
  f.state.canvases[0].comparisonAnnotations = f.state.canvases[0].comparisonAnnotations.filter(a => a.id !== "cmp-img")
  let nextRows = graphRows(f.state, rows)
  f.database.apply({ tables: diffRows(rows, nextRows), sources: f.sources, images: [] })
  rows = nextRows
  assert.equal(f.database.db.prepare("SELECT COUNT(*) AS count FROM sqlar WHERE name = ?").get(sharedImageFile).count, 1)
  assert.deepEqual(await f.database.readImage(sharedImageFile), sharedBytes)

  // Moving the image only to comparison and deleting from canvas also keeps sqlar intact.
  f.state.canvases[0].comparisonAnnotations.push({ id: "cmp-img", type: "image", imageFile: sharedImageFile, imageMediaType: "image/png", name: "shared.png", position: { x: 150, y: 160 }, width: 120, height: 80 })
  f.state.canvases[0].annotations = f.state.canvases[0].annotations.filter(a => a.id !== "canvas-img")
  nextRows = graphRows(f.state, rows)
  f.database.apply({ tables: diffRows(rows, nextRows), sources: f.sources, images: [] })
  rows = nextRows
  assert.equal(f.database.db.prepare("SELECT COUNT(*) AS count FROM sqlar WHERE name = ?").get(sharedImageFile).count, 1)

  // Removing from both surfaces garbage-collects the sqlar entry.
  f.state.canvases[0].comparisonAnnotations = f.state.canvases[0].comparisonAnnotations.filter(a => a.id !== "cmp-img")
  nextRows = graphRows(f.state, rows)
  f.database.apply({ tables: diffRows(rows, nextRows), sources: f.sources, images: [] })
  assert.equal(f.database.db.prepare("SELECT COUNT(*) AS count FROM sqlar WHERE name = ?").get(sharedImageFile).count, 0)
})

test("energy references roundtrip per canvas and migrate an existing single-reference document without losing scientific data", async t => {
  const f = await fixture(t)
  const { connect } = require("./sqlite-driver.cjs")
  const migratedDirectory = path.join(f.directory, "legacy")
  await fs.mkdir(migratedDirectory)
  const snapshot = path.join(migratedDirectory, "working.sqlite")
  await publishDatabase(f.database.db, snapshot, null, validateSnapshot)
  const currentSchema = await fs.readFile(path.join(__dirname, "project-schema.sql"), "utf8")
  const oldProjectSql = /CREATE TABLE project \([\s\S]*?\) STRICT;/.exec(currentSchema)[0]
    .replace("  active_canvas_id TEXT NOT NULL", "  baseline_node_id TEXT,\n  active_canvas_id TEXT NOT NULL")
  const oldNodesSql = /CREATE TABLE nodes \([\s\S]*?\) STRICT, WITHOUT ROWID;/.exec(currentSchema)[0]
    .replace("  energy_reference    INTEGER CHECK (energy_reference = 1),\n", "")
  const raw = connect(snapshot)
  try {
    const columns = raw.prepare("PRAGMA table_info(nodes)").all().map(row => row.name).filter(name => name !== "energy_reference").join(",")
    raw.exec(`PRAGMA foreign_keys = OFF; BEGIN;
      CREATE TEMP TABLE project_backup AS SELECT * FROM project;
      CREATE TEMP TABLE nodes_backup AS SELECT * FROM nodes;
      DROP TABLE project; DROP TABLE nodes;
      ${oldProjectSql} ${oldNodesSql}
      INSERT INTO project SELECT id, label, energy_source, 'n1', active_canvas_id FROM project_backup;
      INSERT INTO nodes (${columns}) SELECT ${columns} FROM nodes_backup;
      DROP TABLE project_backup; DROP TABLE nodes_backup;
      PRAGMA user_version = 3; COMMIT;`)
  } finally { raw.close() }
  const migrated = new ProjectDatabase(migratedDirectory, { existing: true })
  try {
    const state = decodeOverview(migrated.overview(), "migrated")
    const node = state.canvases[0].nodes[0]
    assert.equal(node.energyReference, true)
    assert.equal(node.energyGas, f.state.canvases[0].nodes[0].energyGas)
    assert.deepEqual(node.corrections, f.state.canvases[0].nodes[0].corrections)
    assert.equal(node.manualStructureMolfile, "a molfile")
    assert.deepEqual(await fs.readFile((await migrated.materialize("s1", f.sources[0].sha256)).filePath), f.bytes)

    const before = graphRows(state)
    state.canvases[0].nodes.push({ ...node, id: "n2" })
    state.canvases.push({ ...state.canvases[0], id: "c2", nodes: [{ ...node, energyReference: undefined }] })
    migrated.apply({ tables: diffRows(before, graphRows(state, before)), sources: f.sources, images: [] })
    const output = path.join(f.directory, "Multiple references.rxncanvas")
    await publishDatabase(migrated.db, output, null, validateSnapshot)
    const reopenDirectory = path.join(f.directory, "multiple")
    await fs.mkdir(reopenDirectory)
    await copyDocument(output, path.join(reopenDirectory, "working.sqlite"))
    const reopened = new ProjectDatabase(reopenDirectory, { existing: true })
    try {
      const saved = decodeOverview(reopened.overview(), "saved")
      assert.deepEqual(saved.canvases.map(canvas => canvas.nodes.filter(node => node.energyReference).map(node => node.id)), [["n1", "n2"], []])
    } finally { reopened.close() }
  } finally { migrated.close() }
})

test("legacy v1 SQLite documents retain annotations when migrated to the current schema", async t => {
  const { connect } = require("./sqlite-driver.cjs")
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "rxncanvas-v1-migrate-"))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const v1Schema = (await fs.readFile(path.join(__dirname, "project-schema.sql"), "utf8"))
    .replace("  surface          TEXT NOT NULL DEFAULT 'canvas' CHECK (surface IN ('canvas', 'comparison')),\n", "")
    .replace("PRIMARY KEY (canvas_id, surface, id)", "PRIMARY KEY (canvas_id, id)")
    .replace("  energy_reference    INTEGER CHECK (energy_reference = 1),\n", "")
    .replace("  active_canvas_id TEXT NOT NULL", "  baseline_node_id TEXT,\n  active_canvas_id TEXT NOT NULL")
  const v1Path = path.join(dir, "working.sqlite")
  const rawDb = connect(v1Path)
  try {
    rawDb.exec(`PRAGMA auto_vacuum = FULL; PRAGMA application_id = 0x52584e43; PRAGMA user_version = 1; ${v1Schema}`)
    rawDb.prepare("INSERT INTO project VALUES (1, 'Legacy', 'solution', NULL, 'c1')").run()
    rawDb.prepare("INSERT INTO canvases VALUES ('c1', 0, 'Main', 0, 0, 1, '[]', '[]', '[]')").run()
    rawDb.prepare("INSERT INTO annotations VALUES ('c1', 'legacy-note', 0, 'text', 12, 34, NULL, NULL, 'Old canvas note', NULL, NULL, NULL)").run()
  } finally { rawDb.close() }

  const migrated = new ProjectDatabase(dir, { existing: true })
  try {
    assert.equal(migrated.db.prepare("PRAGMA user_version").get().user_version, 4)
    const decoded = decodeOverview(migrated.overview(), "legacy")
    assert.equal(decoded.canvases[0].annotations.length, 1)
    assert.equal(decoded.canvases[0].annotations[0].text, "Old canvas note")
    assert.deepEqual(decoded.canvases[0].comparisonAnnotations, [])
    const published = path.join(dir, "Migrated.rxncanvas")
    await publishDatabase(migrated.db, published, null, validateSnapshot)
  } finally { migrated.close() }
})

module.exports = { project, source }
