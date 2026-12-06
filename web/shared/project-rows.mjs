function invariant(condition, message) {
  if (!condition) throw new Error(message)
}
export function sourceEntryName(id, name) {
  invariant(typeof id === "string" && /^[A-Za-z0-9._-]+$/.test(id) && id !== "." && id !== "..", "Invalid source id.")
  const filename = String(name).split(/[\\/]/).pop().replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
  invariant(filename && filename !== "." && filename !== "..", "Invalid source filename.")
  return `sources/${id}/${filename}`
}
function validateRows(tables) {
  for (const [table, rows] of Object.entries(tables)) {
    const keys = keyColumns[table]
    const seen = new Set()
    for (const row of rows) {
      if (keys) {
        const key = JSON.stringify(keys.map(column => row[column]))
        invariant(!seen.has(key), `Duplicate id in ${table}.`)
        seen.add(key)
      }
      for (const value of Object.values(row)) invariant(value === null || typeof value === "string" || (typeof value === "number" && Number.isFinite(value)), `Invalid value in ${table}.`)
    }
  }
}
export const GRAPH_TABLES = ["project", "canvases", "nodes", "node_corrections", "node_structures", "edges", "barriers", "annotations"]
export const SOURCE_TABLES = ["sources", "source_parses", "structures", "candidates", "parse_warnings", "structure_atoms", "vibration_modes", "vibration_displacements"]
export const DETAIL_TABLES = ["structure_atoms", "vibration_modes", "vibration_displacements"]
const ENERGY = [["egasHartree", "egas_hartree"], ["gasBasisFunctions", "gas_basis_functions"], ["ggasHartree", "ggas_hartree"], ["ggas1mHartree", "ggas_1m_hartree"],
  ["standardStateCorrectionHartree", "standard_state_correction_hartree"], ["esolHartree", "esol_hartree"], ["solBasisFunctions", "sol_basis_functions"], ["gsolHartree", "gsol_hartree"]]
const DEAD_ENERGY = ["ggasShermoHartree", "ggasShermo1mHartree", "sgauTran", "swhitTran", "entropyDelta", "entropyCorrectionHartree"]


const nul = (value) => value === undefined ? null : value
function energyColumns(table, where) {
  const row = Object.fromEntries(ENERGY.map(([, column]) => [column, null]))
  if (table == null) return row
  for (const key of DEAD_ENERGY) invariant(table[key] == null, `Unsupported energy field ${where}.${key}`)
  for (const [key, column] of ENERGY) row[column] = nul(table[key])
  return row
}

// Retain sort keys until floating-point precision requires renumbering.
export function assignPositions(previous, orderedIds) {
  invariant(new Set(orderedIds).size === orderedIds.length, "Duplicate object id in a list.")
  const result = new Map()
  let low = null
  for (let index = 0; index < orderedIds.length; index++) {
    const kept = previous.get(orderedIds[index])
    if (kept !== undefined && (low === null || kept > low)) {
      result.set(orderedIds[index], kept)
      low = kept
      continue
    }
    let end = index
    while (end < orderedIds.length && !(previous.get(orderedIds[end]) !== undefined && (low === null || previous.get(orderedIds[end]) > low))) end++
    const high = end < orderedIds.length ? previous.get(orderedIds[end]) : null
    const count = end - index
    for (let offset = 0; offset < count; offset++) {
      const value = low === null && high === null ? offset
        : high === null ? low + offset + 1
        : low === null ? high - (count - offset)
        : low + (high - low) * (offset + 1) / (count + 1)
      result.set(orderedIds[index + offset], value)
    }
    low = result.get(orderedIds[end - 1])
    index = end - 1
  }
  const positions = [...result.values()]
  return positions.some((value, index) => !Number.isFinite(value) || (index > 0 && value <= positions[index - 1]))
    ? new Map(orderedIds.map((id, index) => [id, index])) : result
}

export function graphRows(project, previous) {
  const rows = Object.fromEntries(GRAPH_TABLES.map(table => [table, []]))
  const sortKeys = (table, scope, ids) => assignPositions(new Map((previous?.[table] ?? []).filter(scope).map(row => [row.id, row.position])), ids)
  rows.project.push({ id: 1, label: project.project.label, energy_source: project.energySettings?.energySource ?? "solution", active_canvas_id: project.activeCanvasId })
  const canvasKeys = sortKeys("canvases", () => true, project.canvases.map(canvas => canvas.id))
  project.canvases.forEach((canvas) => {
    const here = (row) => row.canvas_id === canvas.id
    const nodeKeys = sortKeys("nodes", here, canvas.nodes.map(node => node.id)), edgeKeys = sortKeys("edges", here, (canvas.edges ?? []).map(edge => edge.id))
    const barrierKeys = sortKeys("barriers", here, (canvas.barriers ?? []).map(barrier => barrier.id))
    const annotationKeys = sortKeys("annotations", row => here(row) && (row.surface ?? "canvas") === "canvas", (canvas.annotations ?? []).map(annotation => annotation.id))
    const comparisonAnnotationKeys = sortKeys("annotations", row => here(row) && row.surface === "comparison", (canvas.comparisonAnnotations ?? []).map(annotation => annotation.id))
    rows.canvases.push({ id: canvas.id, position: canvasKeys.get(canvas.id), label: canvas.label, viewport_x: canvas.viewport.x, viewport_y: canvas.viewport.y, viewport_zoom: canvas.viewport.zoom,
      selected_node_ids: JSON.stringify(canvas.selectedNodeIds ?? []), selected_edge_ids: JSON.stringify(canvas.selectedEdgeIds ?? []), selected_barrier_ids: JSON.stringify(canvas.selectedBarrierIds ?? []) })
    const seen = new Set()
    canvas.nodes.forEach((node) => {
      const position = nodeKeys.get(node.id)
      invariant(!seen.has(node.id), `duplicate node id on one canvas: ${node.id}`); seen.add(node.id)
      rows.nodes.push({ canvas_id: canvas.id, id: node.id, position, label: node.label, formula: node.formula, kind: node.kind, path_role: nul(node.pathRole), coefficient: nul(node.coefficient), energy_reference: node.energyReference || project.energySettings?.baselineNodeId === node.id ? 1 : null, method: node.method, solvent: node.solvent,
        energy_gas: nul(node.energyGas), energy_solution: nul(node.energySolution), energy_unit: node.energyUnit, source_status: nul(node.sourceStatus), source_id: nul(node.sourceFileId), source_candidate_id: nul(node.sourceCandidateId),
        source_object_index: nul(node.sourceObjectIndex), parser_id: nul(node.parserId), parser_version: nul(node.parserVersion), role_hint: nul(node.roleHint), charge: nul(node.charge), spin_multiplicity: nul(node.spinMultiplicity),
        x: node.position.x, y: node.position.y, width: nul(node.size?.width), height: nul(node.size?.height), ...energyColumns(node.energyTable, "node.energyTable") })
      ;(node.corrections ?? []).forEach((c, index) => rows.node_corrections.push({ canvas_id: canvas.id, node_id: node.id, id: c.id, position: index, kind: c.kind, value: c.value, unit: c.unit, note: nul(c.note) }))
      if (node.manualStructureKet || node.manualStructureMolfile || node.manualStructureCdxml) rows.node_structures.push({ canvas_id: canvas.id, node_id: node.id, ket: nul(node.manualStructureKet), molfile: nul(node.manualStructureMolfile), cdxml: nul(node.manualStructureCdxml) })
    })
    ;(canvas.edges ?? []).forEach((edge) => {
      rows.edges.push({ canvas_id: canvas.id, id: edge.id, position: edgeKeys.get(edge.id), source_node_id: edge.sourceId, target_node_id: edge.targetId, label: edge.label, step_role: nul(edge.stepRole), path_edge_id: nul(edge.pathEdgeId) }) })
    ;(canvas.barriers ?? []).forEach((barrier) => {
      rows.barriers.push({ canvas_id: canvas.id, id: barrier.id, position: barrierKeys.get(barrier.id), source_node_id: barrier.sourceId, target_node_id: barrier.targetId, label: nul(barrier.label) }) })
    ;(canvas.annotations ?? []).forEach((annotation) => rows.annotations.push({ canvas_id: canvas.id, surface: "canvas", id: annotation.id, position: annotationKeys.get(annotation.id), type: annotation.type, x: annotation.position.x, y: annotation.position.y,
      width: nul(annotation.width), height: nul(annotation.height), text: annotation.type === "text" ? annotation.text : null, image_file: nul(annotation.imageFile), image_media_type: nul(annotation.imageMediaType), image_label: nul(annotation.name) }))
    ;(canvas.comparisonAnnotations ?? []).forEach((annotation) => rows.annotations.push({ canvas_id: canvas.id, surface: "comparison", id: annotation.id, position: comparisonAnnotationKeys.get(annotation.id), type: annotation.type, x: annotation.position.x, y: annotation.position.y,
      width: nul(annotation.width), height: nul(annotation.height), text: annotation.type === "text" ? annotation.text : null, image_file: nul(annotation.imageFile), image_media_type: nul(annotation.imageMediaType), image_label: nul(annotation.name) }))
  })
  validateRows(rows)
  return rows
}
const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b)
export function sourceRows(file, position = 0) {
  if (!/^[A-Za-z0-9._-]+$/.test(file.id) || file.id === "." || file.id === "..") throw new Error("Invalid source id.")
  const rows = Object.fromEntries(SOURCE_TABLES.map(table => [table, []]))
  const storedFile = sourceEntryName(file.id, file.name)
  rows.sources.push({ id: file.id, position, name: file.name, kind: file.kind, status: file.status, byte_size: file.size, sha256: (file.checksum ?? "").replace(/^sha256:/, ""), stored_file: storedFile })
  const parse = file.parse
  if (!parse) return { rows, storedFile }
  const assigned = []
  const structureFor = (preview) => {
    if (!preview) return null
    const existing = assigned.findIndex(candidate => sameValue(candidate, preview))
    if (existing >= 0) return existing
    const structure = assigned.push(preview) - 1
    rows.structures.push({ source_id: file.id, structure, atom_count: preview.atomCount, has_3d: Number(preview.has3d), preview_kind: preview.previewKind, elements: JSON.stringify(preview.elements) })
    ;(preview.atoms ?? []).forEach((atom, index) => rows.structure_atoms.push({ source_id: file.id, structure, atom_index: index, element: atom.element, x_angstrom: atom.x, y_angstrom: atom.y, z_angstrom: atom.z }))
    ;(preview.vibrationModes ?? []).forEach((mode, modePosition) => {
      rows.vibration_modes.push({ source_id: file.id, structure, position: modePosition, mode_id: mode.modeId, mode_index: mode.modeIndex, frequency_cm1: mode.frequencyCm1, kind: mode.kind, reduced_mass_amu: nul(mode.reducedMassAmu),
        force_constant: nul(mode.forceConstant), ir_intensity_km_mol: nul(mode.irIntensityKmMol), raman_activity: nul(mode.ramanActivity), origin: mode.source })
      ;(modePosition === 0 ? mode.displacements : []).forEach((d) => { invariant(Number.isInteger(d.atomIndex) && d.atomIndex >= 0, "Invalid displacement atom index."); rows.vibration_displacements.push({ source_id: file.id, structure, mode_position: modePosition, atom_index: d.atomIndex, dx: d.dx, dy: d.dy, dz: d.dz }) })
    })
    return structure
  }
  const candidateStructures = parse.candidates.map(candidate => structureFor(candidate.coordinatePreview))
  let summary = parse.coordinatePreview
  if (summary && Object.hasOwn(summary, "candidateIndex")) summary = parse.candidates[summary.candidateIndex].coordinatePreview
  rows.source_parses.push({ source_id: file.id, parsed_sha256: (file.parseChecksum ?? file.checksum).replace(/^sha256:/, ""), parser_id: nul(parse.parserId), parser_version: nul(parse.parserVersion), parse_scope: nul(parse.parseScope),
    parsed: Number(parse.parsed), confidence: nul(parse.confidence), label: parse.label, source_kind: parse.sourceKind, formula: parse.formula, node_kind: parse.kind, method: parse.method, solvent: parse.solvent,
    energy_gas: nul(parse.energyGas), energy_solution: nul(parse.energySolution), energy_unit: parse.energyUnit, object_count: parse.objectCount, termination_status: nul(parse.terminationStatus), termination_label: nul(parse.terminationLabel),
    job_cpu_time: nul(parse.jobCpuTime), elapsed_time: nul(parse.elapsedTime), summary_structure: structureFor(summary), ...energyColumns(parse.energyTable, "parse.energyTable") })
  parse.warnings.forEach((w, index) => rows.parse_warnings.push({ source_id: file.id, candidate_position: null, position: index, code: w.code, message: w.message, target: nul(w.target) }))
  parse.candidates.forEach((candidate, index) => {
    rows.candidates.push({ source_id: file.id, position: index, candidate_id: candidate.candidateId, object_index: candidate.objectIndex, label: candidate.label, formula: candidate.formula, charge: nul(candidate.charge),
      spin_multiplicity: nul(candidate.spinMultiplicity), method: candidate.method, energy_gas: nul(candidate.energyGas), energy_solution: nul(candidate.energySolution), energy_unit: candidate.energyUnit, role_hint: candidate.roleHint,
      structure: candidateStructures[index], ...energyColumns(candidate.energyTable, "candidate.energyTable") })
    candidate.warnings.forEach((w, at) => rows.parse_warnings.push({ source_id: file.id, candidate_position: index, position: at, code: w.code, message: w.message, target: nul(w.target) }))
  })
  validateRows(rows)
  return { rows, storedFile }
}
// state-based diff over rows: the only thing the renderer sends at Save
export const keyColumns = { project: ["id"], canvases: ["id"], nodes: ["canvas_id", "id"], node_corrections: ["canvas_id", "node_id", "id"], node_structures: ["canvas_id", "node_id"], edges: ["canvas_id", "id"], barriers: ["canvas_id", "id"], annotations: ["canvas_id", "surface", "id"] }
export function diffRows(baseline, current) {
  const tables = {}
  for (const table of GRAPH_TABLES) {
    const keyOf = (row) => JSON.stringify(keyColumns[table].map(column => row[column]))
    const before = new Map((baseline?.[table] ?? []).map(row => [keyOf(row), row])), after = new Map(current[table].map(row => [keyOf(row), row]))
    const upsert = [...after].filter(([key, row]) => {
      const old = before.get(key)
      return !old || Object.keys(old).length !== Object.keys(row).length || Object.keys(row).some(column => old[column] !== row[column])
    }).map(([, row]) => row)
    const removed = [...before.keys()].filter(key => !after.has(key)).map(key => JSON.parse(key))
    if (upsert.length || removed.length) tables[table] = { upsert, delete: removed }
  }
  return tables
}


const energyTable = (row) => { const table = {}; for (const [key, column] of ENERGY) if (row[column] !== null) table[key] = row[column]; return Object.keys(table).length ? table : null }
export function decodeOverview(overview, projectId, details = {}) {
  const group = (list, key) => { const map = new Map(); for (const item of list) { const k = key(item); if (!map.has(k)) map.set(k, []); map.get(k).push(item) } return map }
  const atoms = new Map(details.atoms ?? []), modes = new Map(details.modes ?? []), displacements = new Map(details.displacements ?? [])
  const structures = group(overview.structures, row => row.source_id), candidates = group(overview.candidates, row => row.source_id), warnings = group(overview.parse_warnings, row => row.source_id)
  const parses = new Map(overview.source_parses.map(row => [row.source_id, row]))
  const files = overview.sources.map(source => {
    const file = { preview: "", storedPath: source.stored_file, id: source.id, name: source.name, kind: source.kind, size: source.byte_size, status: source.status, checksum: `sha256:${source.sha256}` }
    const parse = parses.get(source.id)
    if (!parse) return file
    file.parseChecksum = `sha256:${parse.parsed_sha256}`
    const cache = new Map()
    const preview = (index) => {
      if (index === null) return null
      if (cache.has(index)) return cache.get(index)
      const header = structures.get(source.id).find(row => row.structure === index)
      const result = { structureIndex: index, atomCount: header.atom_count, has3d: Boolean(header.has_3d), elements: JSON.parse(header.elements), previewKind: header.preview_kind }
      const atomRows = (atoms.get(source.id) ?? []).filter(row => row[0] === index)
      if (atoms.has(source.id)) result.atoms = atomRows.map(row => ({ element: row[2], x: row[3], y: row[4], z: row[5] }))
      const modeRows = (modes.get(source.id) ?? []).filter(row => row[0] === index)
      if (modes.has(source.id)) result.vibrationModes = modeRows.map(row => ({ modeId: row[2], modeIndex: row[3], frequencyCm1: row[4], kind: row[5],
        displacements: (displacements.get(source.id) ?? []).filter(d => d[0] === index && d[1] === row[1]).map(d => ({ atomIndex: d[2], dx: d[3], dy: d[4], dz: d[5] })),
        reducedMassAmu: row[6], forceConstant: row[7], irIntensityKmMol: row[8], ramanActivity: row[9], source: row[10] }))
      cache.set(index, result); return result
    }
    const own = warnings.get(source.id) ?? [], toWarning = (row) => ({ code: row.code, message: row.message, target: row.target })
    file.parse = { label: parse.label, sourceKind: parse.source_kind, formula: parse.formula, kind: parse.node_kind, method: parse.method, solvent: parse.solvent, energyGas: parse.energy_gas, energySolution: parse.energy_solution,
      energyUnit: parse.energy_unit, parsed: Boolean(parse.parsed), parserId: parse.parser_id, parserVersion: parse.parser_version, objectCount: parse.object_count, warnings: own.filter(row => row.candidate_position === null).map(toWarning),
      candidates: (candidates.get(source.id) ?? []).map(row => ({ candidateId: row.candidate_id, objectIndex: row.object_index, label: row.label, formula: row.formula, charge: row.charge, spinMultiplicity: row.spin_multiplicity,
        method: row.method, energyGas: row.energy_gas, energySolution: row.energy_solution, energyUnit: row.energy_unit, coordinatePreview: preview(row.structure), roleHint: row.role_hint,
        warnings: own.filter(w => w.candidate_position === row.position).map(toWarning), energyTable: energyTable(row) })),
      coordinatePreview: preview(parse.summary_structure), energyTable: energyTable(parse), parseScope: parse.parse_scope, confidence: parse.confidence, terminationStatus: parse.termination_status,
      terminationLabel: parse.termination_label, jobCpuTime: parse.job_cpu_time, elapsedTime: parse.elapsed_time }
    return file
  })
  const nodeRows = group(overview.nodes, row => row.canvas_id), edgeRows = group(overview.edges, row => row.canvas_id), barrierRows = group(overview.barriers, row => row.canvas_id)
  const manual = new Map(overview.node_structures.map(row => [`${row.canvas_id}\0${row.node_id}`, row])), corrections = group(overview.node_corrections, row => `${row.canvas_id}\0${row.node_id}`)
  const annotationRows = group(overview.annotations, row => `${row.canvas_id}\0${row.surface ?? "canvas"}`)
  const decodeAnnotation = row => ({ id: row.id, type: row.type, position: { x: row.x, y: row.y }, width: row.width, height: row.height, text: row.text, imageFile: row.image_file, imageMediaType: row.image_media_type, name: row.image_label })
  const canvases = overview.canvases.map(canvas => ({ id: canvas.id, label: canvas.label, viewport: { x: canvas.viewport_x, y: canvas.viewport_y, zoom: canvas.viewport_zoom },
    selectedNodeIds: JSON.parse(canvas.selected_node_ids), selectedEdgeIds: JSON.parse(canvas.selected_edge_ids), selectedBarrierIds: JSON.parse(canvas.selected_barrier_ids),
    nodes: (nodeRows.get(canvas.id) ?? []).map(row => { const structure = manual.get(`${row.canvas_id}\0${row.id}`), list = corrections.get(`${row.canvas_id}\0${row.id}`)
      return { id: row.id, label: row.label, formula: row.formula, kind: row.kind, pathRole: row.path_role, coefficient: row.coefficient, energyReference: row.energy_reference === 1 || undefined, method: row.method, solvent: row.solvent, energyGas: row.energy_gas, energySolution: row.energy_solution,
        energyUnit: row.energy_unit, sourceStatus: row.source_status, sourceFileId: row.source_id, sourceCandidateId: row.source_candidate_id, sourceObjectIndex: row.source_object_index, parserId: row.parser_id,
        parserVersion: row.parser_version, roleHint: row.role_hint, charge: row.charge, spinMultiplicity: row.spin_multiplicity, energyTable: energyTable(row),
        corrections: list?.map(c => ({ id: c.id, kind: c.kind, value: c.value, unit: c.unit, note: c.note })), manualStructureKet: structure?.ket, manualStructureMolfile: structure?.molfile, manualStructureCdxml: structure?.cdxml,
        position: { x: row.x, y: row.y }, size: row.width === null ? undefined : { width: row.width, height: row.height } } }),
    edges: (edgeRows.get(canvas.id) ?? []).map(row => ({ id: row.id, sourceId: row.source_node_id, targetId: row.target_node_id, label: row.label, stepRole: row.step_role, pathEdgeId: row.path_edge_id })),
    barriers: (barrierRows.get(canvas.id) ?? []).map(row => ({ id: row.id, sourceId: row.source_node_id, targetId: row.target_node_id, label: row.label })),
    annotations: (annotationRows.get(`${canvas.id}\0canvas`) ?? []).map(decodeAnnotation),
    comparisonAnnotations: (annotationRows.get(`${canvas.id}\0comparison`) ?? []).map(decodeAnnotation) }))
  return { schemaVersion: 2, packageKind: "rxncanvas-project", importLedger: { schemaVersion: 1, entries: [] }, savedAt: "", project: { id: projectId, meta: "open", label: overview.project.label }, activeCanvasId: overview.project.active_canvas_id, energySettings: { energySource: overview.project.energy_source }, files, canvases }
}
