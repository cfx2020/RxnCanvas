const crypto = require("node:crypto")
const fsSync = require("node:fs")
const fs = require("node:fs/promises")
const path = require("node:path")
const zlib = require("node:zlib")
const { promisify } = require("node:util")
const { connect } = require("./sqlite-driver.cjs")
const { documentError, statIdentity } = require("./project-publication.cjs")

const schema = fsSync.readFileSync(path.join(__dirname, "project-schema.sql"), "utf8")
const applicationId = 0x52584e43
const graphTables = ["project", "canvases", "nodes", "node_corrections", "node_structures", "edges", "barriers", "annotations"]
const sourceTables = ["sources", "source_parses", "structures", "candidates", "parse_warnings", "structure_atoms", "vibration_modes", "vibration_displacements"]
const detailTables = ["structure_atoms", "vibration_modes", "vibration_displacements"]
const maxSourceBytes = 512 * 1024 * 1024
const inflate = promisify(zlib.inflate)
const deflate = promisify(zlib.deflate)
const hashBytes = bytes => crypto.createHash("sha256").update(bytes).digest("hex")
const schemaSignature = db => JSON.stringify(db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name").all())
const currentUserVersion = 4
const reference = connect(":memory:")
reference.exec(schema)
const expectedSchema = schemaSignature(reference)
const annotationsTableSql = /CREATE TABLE annotations \([\s\S]*?\) STRICT;/.exec(schema)[0]
const projectTableSql = /CREATE TABLE project \([\s\S]*?\) STRICT;/.exec(schema)[0]
const nodesTableSql = /CREATE TABLE nodes \([\s\S]*?\) STRICT, WITHOUT ROWID;/.exec(schema)[0]
// v1 had no surface column on annotations; v2 comparison preview also had path_comparisons.
const legacyV1SchemaHash = "b3c7acdc791f58f44c211e06fd3963d187086650bfd11a38b30e4059dc67d553"
const comparisonPreviewSchemaHash = "8046bb522c3e0a2a7af0a78935a01d527b52f120de298ba340c96768b5e45896"
const singleReferenceSchemaHash = "432ff1bf51fa751519713d72d026046b0c4c5493de2b7bad6d5e8a808959655b"
const tableInfo = Object.fromEntries([...graphTables, ...sourceTables].map(table => [table, reference.prepare(`PRAGMA table_info(${table})`).all()]))
reference.close()

function createDatabase(filePath) {
  const descriptor = fsSync.openSync(filePath, "wx", 0o600)
  fsSync.closeSync(descriptor)
  const db = connect(filePath)
  try {
    db.exec(`PRAGMA auto_vacuum = FULL; PRAGMA application_id = ${applicationId}; PRAGMA user_version = ${currentUserVersion}; ${schema}`)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

function validateDatabase(db, { empty = false } = {}) {
  const version = db.prepare("PRAGMA user_version").get().user_version
  const signature = schemaSignature(db)
  const supportedSchema = (version === currentUserVersion && signature === expectedSchema)
    || (version === 1 && hashBytes(signature) === legacyV1SchemaHash)
    || (version === 2 && hashBytes(signature) === comparisonPreviewSchemaHash)
    || (version === 3 && hashBytes(signature) === singleReferenceSchemaHash)
  if (db.prepare("PRAGMA application_id").get().application_id !== applicationId || !supportedSchema) {
    throw documentError("invalid_project", "This is not a supported RxnCanvas SQLite project.")
  }
  if (db.prepare("PRAGMA quick_check").all().some(row => row.quick_check !== "ok")
    || db.prepare("PRAGMA foreign_key_check").all().length) throw documentError("invalid_project", "The project database is damaged.")
  if (!empty) {
    const project = db.prepare("SELECT * FROM project").get()
    if (!project || !db.prepare("SELECT 1 FROM canvases WHERE id = ?").get(project.active_canvas_id)) {
      throw documentError("invalid_project", "The project has no valid active canvas.")
    }
  }
  for (const row of db.prepare("SELECT id, stored_file, byte_size, sha256 FROM sources").iterate()) {
    if (!safeEntry(row.stored_file, "sources/") || !row.stored_file.startsWith(`sources/${row.id}/`)
      || row.byte_size > maxSourceBytes || !/^[a-f0-9]{64}$/.test(row.sha256)) throw documentError("invalid_project", "Invalid source entry.")
  }
  for (const row of db.prepare("SELECT name, sz, length(data) bytes FROM sqlar").iterate()) {
    if (!safeEntry(row.name, "sources/") && !safeEntry(row.name, "images/")) throw documentError("invalid_project", "Invalid embedded file path.")
    if (!Number.isSafeInteger(row.sz) || row.sz < 0 || row.sz > maxSourceBytes || row.bytes === null || row.bytes > maxSourceBytes) {
      throw documentError("invalid_project", "Invalid embedded file size.")
    }
  }
}

function validateSnapshot(filePath) {
  const db = connect(filePath, { readOnly: true })
  try { validateDatabase(db) } finally { db.close() }
}

function safeEntry(name, prefix) {
  return typeof name === "string" && name.startsWith(prefix) && !/[\\\x00-\x1f]/.test(name)
    && name.split("/").every(part => part && part !== "." && part !== ".." && !part.includes(":"))
}

function writeRows(db, table, rows) {
  const info = tableInfo[table]
  if (!info) throw new Error("Unknown database table.")
  const columns = info.map(column => column.name)
  const keys = info.filter(column => column.pk).sort((a, b) => a.pk - b.pk).map(column => column.name)
  const rest = columns.filter(column => !keys.includes(column))
  const conflict = keys.length ? ` ON CONFLICT (${keys.join(",")}) DO UPDATE SET ${rest.map(column => `${column}=excluded.${column}`).join(",")}` : ""
  const statement = db.prepare(`INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})${conflict}`)
  for (const row of rows) {
    if (!row || Object.keys(row).some(key => !columns.includes(key))) throw new Error("Unknown database column.")
    const values = columns.map(column => row[column] ?? null)
    if (values.some(value => value !== null && typeof value !== "string" && !(typeof value === "number" && Number.isFinite(value)))) throw new Error("Invalid database value.")
    statement.run(...values)
  }
}

function readOverview(db) {
  const tables = [...graphTables, ...sourceTables.filter(table => !detailTables.includes(table))]
  const result = {}
  for (const table of tables) {
    const columns = tableInfo[table].map(column => column.name)
    const order = ["canvas_id", "surface", "source_id", "candidate_position", "position"].filter(column => columns.includes(column))
    result[table] = db.prepare(`SELECT * FROM ${table}${order.length ? " ORDER BY " + order.join(",") : ""}`).all()
  }
  result.project = result.project[0]
  return result
}

function readDetails(db, id, parts) {
  const statements = {
    atoms: "SELECT structure, atom_index, element, x_angstrom, y_angstrom, z_angstrom FROM structure_atoms WHERE source_id = ? ORDER BY structure, atom_index",
    modes: "SELECT structure, position, mode_id, mode_index, frequency_cm1, kind, reduced_mass_amu, force_constant, ir_intensity_km_mol, raman_activity, origin FROM vibration_modes WHERE source_id = ? ORDER BY structure, position",
    displacements: "SELECT structure, mode_position, atom_index, dx, dy, dz FROM vibration_displacements WHERE source_id = ? ORDER BY structure, mode_position, atom_index",
  }
  return Object.fromEntries(parts.map(part => {
    if (!Object.hasOwn(statements, part)) throw new Error("Unknown source detail.")
    const statement = db.prepare(statements[part])
    statement.setReturnArrays(true)
    return [part, [id, statement.all(id)]]
  }))
}

async function readEmbedded(db, name, expectedHash) {
  const row = db.prepare("SELECT sz, data FROM sqlar WHERE name = ?").get(name)
  if (!row || !Number.isSafeInteger(row.sz) || row.sz < 0 || row.sz > maxSourceBytes) throw new Error("The embedded original is missing or invalid.")
  const data = Buffer.from(row.data)
  const bytes = row.sz === data.length ? data : await inflate(data, { maxOutputLength: Math.max(1, row.sz) })
  if (bytes.length !== row.sz || (expectedHash && hashBytes(bytes) !== expectedHash)) throw new Error("The embedded original failed its integrity check.")
  return bytes
}

class ProjectDatabase {
  constructor(directory, { existing = false } = {}) {
    this.directory = directory
    this.filePath = path.join(directory, "working.sqlite")
    this.staged = new Map()
    this.pending = new Map()
    if (existing) validateSnapshot(this.filePath)
    this.db = existing ? connect(this.filePath) : createDatabase(this.filePath)
    const version = existing ? this.db.prepare("PRAGMA user_version").get().user_version : currentUserVersion
    if (existing && version < currentUserVersion) {
      try {
        this.db.exec("PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE;")
        if (version < 3) this.db.exec(`
          ${version === 2 ? "DROP TABLE path_comparisons;" : ""}
          CREATE TEMP TABLE annotations_backup AS
            SELECT canvas_id, id, position, type, x, y, width, height, text, image_file, image_media_type, image_label
            FROM annotations;
          DROP TABLE annotations;
          ${annotationsTableSql}
          INSERT INTO annotations (
            canvas_id, surface, id, position, type, x, y, width, height, text, image_file, image_media_type, image_label
          )
          SELECT
            canvas_id, 'canvas', id, position, type, x, y, width, height, text, image_file, image_media_type, image_label
          FROM temp.annotations_backup;
          DROP TABLE temp.annotations_backup;
        `)
        const nodeColumns = tableInfo.nodes.map(column => column.name)
        const nodeValues = nodeColumns.map(column => column === "energy_reference"
          ? "CASE WHEN id = (SELECT baseline_node_id FROM project_backup) THEN 1 ELSE NULL END"
          : column)
        this.db.exec(`
          CREATE TEMP TABLE project_backup AS SELECT * FROM project;
          CREATE TEMP TABLE nodes_backup AS SELECT * FROM nodes;
          DROP TABLE project;
          DROP TABLE nodes;
          ${projectTableSql}
          ${nodesTableSql}
          INSERT INTO project SELECT id, label, energy_source, active_canvas_id FROM project_backup;
          INSERT INTO nodes (${nodeColumns.join(",")}) SELECT ${nodeValues.join(",")} FROM nodes_backup;
          DROP TABLE project_backup;
          DROP TABLE nodes_backup;
          PRAGMA user_version = ${currentUserVersion};
        `)
        validateDatabase(this.db)
        this.db.exec("COMMIT; PRAGMA foreign_keys = ON;")
      } catch (error) {
        if (this.db.isTransaction) this.db.exec("ROLLBACK")
        this.db.close()
        throw error
      }
    }
  }

  overview() { return readOverview(this.db) }

  async auditEntry(name) {
    const source = this.db.prepare("SELECT sha256 FROM sources WHERE stored_file = ?").get(name)
    if (!this.db.prepare("SELECT 1 FROM sqlar WHERE name = ?").get(name)) return
    const expected = source?.sha256 ?? /^images\/([a-f0-9]{64})\./.exec(name)?.[1]
    if (!expected) throw new Error("The embedded file has no integrity checksum.")
    await readEmbedded(this.db, name, expected)
  }

  async stageBytes(filePath, expectedIdentity) {
    const before = await fs.stat(filePath, { bigint: true })
    if (!before.isFile() || before.size > BigInt(maxSourceBytes)) throw new Error("Source files are limited to 512 MiB.")
    if (expectedIdentity && statIdentity(before) !== expectedIdentity) throw new Error("The source changed while parsing. Import it again.")
    const bytes = await fs.readFile(filePath)
    const after = await fs.stat(filePath, { bigint: true })
    if (statIdentity(before) !== statIdentity(after)) throw new Error("The source changed while importing. Import it again.")
    const compressed = await deflate(bytes, { level: 6 })
    const data = compressed.length < bytes.length ? compressed : bytes
    const token = crypto.randomUUID()
    const pendingPath = path.join(this.directory, `pending-${token}`)
    await fs.writeFile(pendingPath, data, { flag: "wx", mode: 0o600 })
    const result = { token, size: bytes.length, checksum: `sha256:${hashBytes(bytes)}` }
    this.pending.set(token, { ...result, path: pendingPath })
    return result
  }

  async stageRows(token, rows) {
    const pending = this.pending.get(token)
    if (!pending) throw new Error("This source import is no longer available.")
    const source = rows.sources?.[0]
    if (!source || rows.sources.length !== 1 || !safeEntry(source.stored_file, `sources/${source.id}/`)) throw new Error("Invalid source rows.")
    const sha256 = pending.checksum.slice(7)
    const key = `${source.id}:${sha256}`
    const filename = path.join(this.directory, `source-${crypto.randomUUID()}.sqlite`)
    const stage = createDatabase(filename)
    try {
      stage.exec("BEGIN IMMEDIATE; PRAGMA defer_foreign_keys = ON")
      stage.prepare("INSERT INTO sqlar VALUES (?, 33060, 0, ?, ?)").run(source.stored_file, pending.size, await fs.readFile(pending.path))
      for (const table of sourceTables) {
        const data = (rows[table] ?? []).map(row => {
          if (table !== "sources" && row.source_id !== source.id) throw new Error("Source rows belong to another source.")
          if (table === "sources") return { ...row, byte_size: pending.size, sha256 }
          if (table === "source_parses") return { ...row, parsed_sha256: sha256 }
          return row
        })
        writeRows(stage, table, data)
      }
      stage.exec("COMMIT")
      validateDatabase(stage, { empty: true })
      const previous = this.staged.get(key)
      this.staged.set(key, filename)
      if (previous) await fs.rm(previous, { force: true })
      this.pending.delete(token)
      await fs.rm(pending.path, { force: true })
      return { size: pending.size, checksum: pending.checksum, storedPath: source.stored_file }
    } catch (error) {
      if (stage.isTransaction) stage.exec("ROLLBACK")
      throw error
    } finally {
      stage.close()
      if (this.staged.get(key) !== filename) await fs.rm(filename, { force: true })
    }
  }

  withSource(id, sha256, action) {
    const current = this.db.prepare("SELECT * FROM sources WHERE id = ?").get(id)
    if (current && current.sha256 === sha256) return action(this.db, current)
    const stagedPath = this.staged.get(`${id}:${sha256}`)
    if (!stagedPath) throw new Error("This source version is not available. Reimport the original file.")
    const stage = connect(stagedPath, { readOnly: true })
    try {
      const result = action(stage, stage.prepare("SELECT * FROM sources WHERE id = ?").get(id))
      if (result && typeof result.then === "function") return result.finally(() => stage.close())
      stage.close()
      return result
    } catch (error) { stage.close(); throw error }
  }

  details(sources, parts) {
    const result = Object.fromEntries(parts.map(part => [part, []]))
    for (const source of sources) {
      const rows = this.withSource(source.id, source.sha256, db => readDetails(db, source.id, parts))
      for (const part of parts) result[part].push(rows[part])
    }
    return result
  }

  async materialize(id, sha256) {
    return this.withSource(id, sha256, async (db, source) => {
      const bytes = await readEmbedded(db, source.stored_file, source.sha256)
      let directory = path.join(this.directory, "files", hashBytes(Buffer.from(id)), sha256)
      const existingPath = path.join(directory, path.posix.basename(source.stored_file))
      try {
        if (hashBytes(await fs.readFile(existingPath)) === source.sha256) {
          return { filePath: existingPath, size: source.byte_size, checksum: `sha256:${source.sha256}` }
        }
        directory = path.join(directory, crypto.randomUUID())
      } catch (error) { if (error.code !== "ENOENT") throw error }
      await fs.mkdir(directory, { recursive: true })
      const target = path.join(directory, path.posix.basename(source.stored_file))
      const temporary = path.join(directory, `.${crypto.randomUUID()}.pending`)
      await fs.writeFile(temporary, bytes, { flag: "wx", mode: 0o400 })
      try { await fs.rename(temporary, target) } finally { await fs.rm(temporary, { force: true }).catch(() => {}) }
      return { filePath: target, size: source.byte_size, checksum: `sha256:${source.sha256}` }
    })
  }

  async readImage(name) {
    const match = /^images\/([a-f0-9]{64})\.(png|jpeg|webp|gif)$/.exec(name)
    if (!match) throw new Error("Invalid image reference.")
    if (this.db.prepare("SELECT 1 FROM sqlar WHERE name = ?").get(name)) return readEmbedded(this.db, name, match[1])
    const bytes = await fs.readFile(path.join(this.directory, "image-" + match[1]))
    if (hashBytes(bytes) !== match[1]) throw new Error("The image failed its integrity check.")
    return bytes
  }

  apply(changes) {
    for (const table of Object.keys(changes.tables)) if (!graphTables.includes(table)) throw new Error("Source details cannot be changed by a graph save.")
    const sources = changes.sources
    if (!Array.isArray(sources) || new Set(sources.map(source => source.id)).size !== sources.length) throw new Error("Invalid source list.")
    const db = this.db
    const attached = []
    try {
      // Copy one immutable source version at a time, never a later import with the same id.
      for (const source of sources) {
        const current = db.prepare("SELECT sha256 FROM sources WHERE id = ?").get(source.id)
        if (current?.sha256 === source.sha256) continue
        const stagedPath = this.staged.get(`${source.id}:${source.sha256}`)
        if (!stagedPath) throw new Error("A required original is unavailable. Reimport it before saving.")
        attached.push({ ...source, path: stagedPath })
      }
      const wantedVersions = new Map(sources.map(source => [source.id, source.sha256]))
      for (const current of db.prepare("SELECT * FROM sources").all()) {
        const key = `${current.id}:${current.sha256}`
        if (wantedVersions.get(current.id) === current.sha256 || this.staged.has(key)) continue
        const filename = path.join(this.directory, `source-${crypto.randomUUID()}.sqlite`)
        const retained = createDatabase(filename)
        try {
          retained.exec("BEGIN; PRAGMA defer_foreign_keys = ON")
          const original = db.prepare("SELECT * FROM sqlar WHERE name = ?").get(current.stored_file)
          retained.prepare("INSERT INTO sqlar VALUES (?, ?, ?, ?, ?)").run(original.name, original.mode, original.mtime, original.sz, original.data)
          for (const table of sourceTables) writeRows(retained, table, db.prepare(`SELECT * FROM ${table} WHERE ${table === "sources" ? "id" : "source_id"} = ?`).all(current.id))
          retained.exec("COMMIT")
          this.staged.set(key, filename)
        } finally {
          retained.close()
          if (this.staged.get(key) !== filename) fsSync.rmSync(filename, { force: true })
        }
      }
      for (const image of db.prepare("SELECT name, sz, data FROM sqlar WHERE name LIKE 'images/%'").iterate()) {
        const match = /^images\/([a-f0-9]{64})\./.exec(image.name)
        if (match) {
          const bytes = image.sz === image.data.length ? image.data : zlib.inflateSync(image.data, { maxOutputLength: Math.max(1, image.sz) })
          if (bytes.length !== image.sz || hashBytes(bytes) !== match[1]) throw new Error("The image failed its integrity check.")
          fsSync.writeFileSync(path.join(this.directory, "image-" + match[1]), bytes, { mode: 0o600 })
        }
      }
      db.exec("BEGIN IMMEDIATE; PRAGMA defer_foreign_keys = ON")
      const wanted = new Map(sources.map(source => [source.id, source]))
      for (const current of db.prepare("SELECT id, stored_file, sha256 FROM sources").all()) {
        if (wanted.get(current.id)?.sha256 === current.sha256) continue
        db.prepare("DELETE FROM sources WHERE id = ?").run(current.id)
        db.prepare("DELETE FROM sqlar WHERE name = ?").run(current.stored_file)
      }
      for (const source of attached) {
        const stage = connect(source.path, { readOnly: true })
        try {
          const original = stage.prepare("SELECT * FROM sqlar").get()
          db.prepare("INSERT INTO sqlar VALUES (?, ?, ?, ?, ?)").run(original.name, original.mode, original.mtime, original.sz, original.data)
          for (const table of sourceTables) writeRows(db, table, stage.prepare(`SELECT * FROM ${table}`).all())
        } finally { stage.close() }
      }
      for (const source of sources) db.prepare("UPDATE sources SET position = ? WHERE id = ? AND position <> ?").run(source.position, source.id, source.position)
      for (const image of changes.images ?? []) {
        if (!(image.bytes instanceof Uint8Array) || image.bytes.byteLength > 10 * 1024 * 1024
          || !new RegExp(`^images/${hashBytes(image.bytes)}\\.(png|jpeg|webp|gif)$`).test(image.name)) throw new Error("Invalid image data.")
        db.prepare("INSERT OR IGNORE INTO sqlar VALUES (?, 33060, 0, ?, ?)").run(image.name, image.bytes.length, image.bytes)
      }
      for (const table of [...graphTables].reverse()) {
        const keys = tableInfo[table].filter(column => column.pk).sort((a, b) => a.pk - b.pk).map(column => column.name)
        const remove = db.prepare(`DELETE FROM ${table} WHERE ${keys.map(key => key + " = ?").join(" AND ")}`)
        for (const key of changes.tables[table]?.delete ?? []) remove.run(...key)
      }
      for (const table of graphTables) writeRows(db, table, changes.tables[table]?.upsert ?? [])
      db.exec("DELETE FROM sqlar WHERE name LIKE 'images/%' AND name NOT IN (SELECT image_file FROM annotations WHERE image_file IS NOT NULL)")
      const project = db.prepare("SELECT active_canvas_id FROM project").get()
      if (!project || !db.prepare("SELECT 1 FROM canvases WHERE id = ?").get(project.active_canvas_id)) throw new Error("A project must have an active canvas.")
      db.exec("COMMIT")
    } catch (error) {
      if (db.isTransaction) db.exec("ROLLBACK")
      throw error
    }
  }

  close() { this.db.close() }
}

module.exports = { ProjectDatabase, createDatabase, readOverview, validateDatabase, validateSnapshot, readEmbedded, graphTables, sourceTables, detailTables, hashBytes }
