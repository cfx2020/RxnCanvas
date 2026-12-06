CREATE TABLE project (
  id               INTEGER PRIMARY KEY CHECK (id = 1),
  label            TEXT NOT NULL,
  energy_source    TEXT NOT NULL CHECK (energy_source IN ('gas', 'solution')),
  active_canvas_id TEXT NOT NULL
) STRICT;

CREATE TABLE canvases (
  id                   TEXT PRIMARY KEY,
  position             REAL NOT NULL,
  label                TEXT NOT NULL,
  viewport_x           REAL NOT NULL,
  viewport_y           REAL NOT NULL,
  viewport_zoom        REAL NOT NULL CHECK (viewport_zoom > 0),
  selected_node_ids    TEXT NOT NULL CHECK (json_valid(selected_node_ids)),
  selected_edge_ids    TEXT NOT NULL CHECK (json_valid(selected_edge_ids)),
  selected_barrier_ids TEXT NOT NULL CHECK (json_valid(selected_barrier_ids))
) STRICT, WITHOUT ROWID;

CREATE TABLE nodes (
  canvas_id           TEXT NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
  id                  TEXT NOT NULL,
  position            REAL NOT NULL,
  label               TEXT NOT NULL,
  formula             TEXT NOT NULL,
  kind                TEXT NOT NULL CHECK (kind IN ('reactant', 'transition', 'intermediate', 'product')),
  path_role           TEXT CHECK (path_role IN ('state', 'participant')),
  coefficient         REAL CHECK (coefficient <> 0),
  energy_reference    INTEGER CHECK (energy_reference = 1),
  method              TEXT NOT NULL,
  solvent             TEXT NOT NULL,
  energy_gas          REAL,
  energy_solution     REAL,
  energy_unit         TEXT NOT NULL CHECK (energy_unit IN ('hartree', 'kcal/mol')),
  source_status       TEXT CHECK (source_status IN ('parsed', 'staged', 'demo')),
  source_id           TEXT,
  source_candidate_id TEXT,
  source_object_index INTEGER,
  parser_id           TEXT,
  parser_version      TEXT,
  role_hint           TEXT,
  charge              INTEGER,
  spin_multiplicity   INTEGER,
  x                   REAL NOT NULL,
  y                   REAL NOT NULL,
  width               REAL CHECK (width > 0),
  height              REAL CHECK (height > 0),
  egas_hartree                      REAL,
  gas_basis_functions               INTEGER,
  ggas_hartree                      REAL,
  ggas_1m_hartree                   REAL,
  standard_state_correction_hartree REAL,
  esol_hartree                      REAL,
  sol_basis_functions               INTEGER,
  gsol_hartree                      REAL,
  PRIMARY KEY (canvas_id, id),
  CHECK ((width IS NULL) = (height IS NULL))
) STRICT, WITHOUT ROWID;

CREATE TABLE node_corrections (
  canvas_id TEXT NOT NULL,
  node_id   TEXT NOT NULL,
  id        TEXT NOT NULL,
  position  REAL NOT NULL,
  kind      TEXT NOT NULL CHECK (kind IN ('manual', 'solvation', 'resonance', 'other')),
  value     REAL NOT NULL,
  unit      TEXT NOT NULL CHECK (unit IN ('hartree', 'kcal/mol', 'kj/mol')),
  note      TEXT,
  PRIMARY KEY (canvas_id, node_id, id),
  FOREIGN KEY (canvas_id, node_id) REFERENCES nodes(canvas_id, id) ON DELETE CASCADE
) STRICT, WITHOUT ROWID;

CREATE TABLE node_structures (
  canvas_id TEXT NOT NULL,
  node_id   TEXT NOT NULL,
  ket       TEXT,
  molfile   TEXT,
  cdxml     TEXT,
  PRIMARY KEY (canvas_id, node_id),
  FOREIGN KEY (canvas_id, node_id) REFERENCES nodes(canvas_id, id) ON DELETE CASCADE,
  CHECK (ket IS NOT NULL OR molfile IS NOT NULL OR cdxml IS NOT NULL)
) STRICT;

CREATE TABLE edges (
  canvas_id      TEXT NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
  id             TEXT NOT NULL,
  position       REAL NOT NULL,
  source_node_id TEXT NOT NULL,
  target_node_id TEXT NOT NULL,
  label          TEXT NOT NULL,
  step_role      TEXT CHECK (step_role IN ('path', 'addition', 'release', 'branch')),
  path_edge_id   TEXT,
  PRIMARY KEY (canvas_id, id),
  CHECK (path_edge_id IS NULL OR step_role IN ('addition', 'release'))
) STRICT, WITHOUT ROWID;

CREATE TABLE barriers (
  canvas_id      TEXT NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
  id             TEXT NOT NULL,
  position       REAL NOT NULL,
  source_node_id TEXT NOT NULL,
  target_node_id TEXT NOT NULL,
  label          TEXT,
  PRIMARY KEY (canvas_id, id)
) STRICT, WITHOUT ROWID;

CREATE TABLE sqlar (
  name  TEXT PRIMARY KEY,
  mode  INT,
  mtime INT,
  sz    INT,
  data  BLOB
);

CREATE TABLE annotations (
  canvas_id        TEXT NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
  surface          TEXT NOT NULL DEFAULT 'canvas' CHECK (surface IN ('canvas', 'comparison')),
  id               TEXT NOT NULL,
  position         REAL NOT NULL,
  type             TEXT NOT NULL CHECK (type IN ('text', 'image')),
  x                REAL NOT NULL,
  y                REAL NOT NULL,
  width            REAL,
  height           REAL,
  text             TEXT,
  image_file       TEXT REFERENCES sqlar(name),
  image_media_type TEXT,
  image_label      TEXT,
  PRIMARY KEY (canvas_id, surface, id),
  CHECK ((type = 'text') = (text IS NOT NULL)),
  CHECK ((type = 'image') = (image_file IS NOT NULL AND image_media_type IS NOT NULL
                             AND width IS NOT NULL AND height IS NOT NULL))
) STRICT;

CREATE TABLE sources (
  id          TEXT PRIMARY KEY,
  position    REAL NOT NULL,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('ready', 'parsed', 'staged')),
  byte_size   INTEGER NOT NULL CHECK (byte_size >= 0),
  sha256      TEXT NOT NULL CHECK (length(sha256) = 64),
  stored_file TEXT NOT NULL UNIQUE REFERENCES sqlar(name)
) STRICT, WITHOUT ROWID;

CREATE TABLE source_parses (
  source_id          TEXT PRIMARY KEY REFERENCES sources(id) ON DELETE CASCADE,
  parsed_sha256      TEXT NOT NULL CHECK (length(parsed_sha256) = 64),
  parser_id          TEXT,
  parser_version     TEXT,
  parse_scope        TEXT CHECK (parse_scope IN ('preview', 'full-file')),
  parsed             INTEGER NOT NULL CHECK (parsed IN (0, 1)),
  confidence         TEXT CHECK (confidence IN ('high', 'medium', 'low')),
  label              TEXT NOT NULL,
  source_kind        TEXT NOT NULL,
  formula            TEXT NOT NULL,
  node_kind          TEXT NOT NULL CHECK (node_kind IN ('reactant', 'transition', 'intermediate', 'product')),
  method             TEXT NOT NULL,
  solvent            TEXT NOT NULL,
  energy_gas         REAL,
  energy_solution    REAL,
  energy_unit        TEXT NOT NULL CHECK (energy_unit IN ('hartree', 'kcal/mol')),
  object_count       INTEGER NOT NULL,
  termination_status TEXT CHECK (termination_status IN ('normal', 'error', 'running', 'unknown')),
  termination_label  TEXT,
  job_cpu_time       TEXT,
  elapsed_time       TEXT,
  summary_structure  INTEGER,
  egas_hartree                      REAL,
  gas_basis_functions               INTEGER,
  ggas_hartree                      REAL,
  ggas_1m_hartree                   REAL,
  standard_state_correction_hartree REAL,
  esol_hartree                      REAL,
  sol_basis_functions               INTEGER,
  gsol_hartree                      REAL,
  FOREIGN KEY (source_id, summary_structure) REFERENCES structures(source_id, structure) DEFERRABLE INITIALLY DEFERRED
) STRICT, WITHOUT ROWID;

CREATE TABLE candidates (
  source_id         TEXT NOT NULL REFERENCES source_parses(source_id) ON DELETE CASCADE,
  position          INTEGER NOT NULL,
  candidate_id      TEXT NOT NULL,
  object_index      INTEGER NOT NULL,
  label             TEXT NOT NULL,
  formula           TEXT NOT NULL,
  charge            INTEGER,
  spin_multiplicity INTEGER,
  method            TEXT NOT NULL,
  energy_gas        REAL,
  energy_solution   REAL,
  energy_unit       TEXT NOT NULL CHECK (energy_unit IN ('hartree', 'kcal/mol')),
  role_hint         TEXT NOT NULL,
  structure         INTEGER,
  egas_hartree                      REAL,
  gas_basis_functions               INTEGER,
  ggas_hartree                      REAL,
  ggas_1m_hartree                   REAL,
  standard_state_correction_hartree REAL,
  esol_hartree                      REAL,
  sol_basis_functions               INTEGER,
  gsol_hartree                      REAL,
  PRIMARY KEY (source_id, position),
  FOREIGN KEY (source_id, structure) REFERENCES structures(source_id, structure) DEFERRABLE INITIALLY DEFERRED
) STRICT, WITHOUT ROWID;

CREATE TABLE parse_warnings (
  source_id          TEXT NOT NULL REFERENCES source_parses(source_id) ON DELETE CASCADE,
  candidate_position INTEGER,
  position           INTEGER NOT NULL,
  code               TEXT NOT NULL,
  message            TEXT NOT NULL,
  target             TEXT
) STRICT;

CREATE INDEX parse_warnings_by_source ON parse_warnings(source_id);

CREATE TABLE structures (
  source_id    TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  structure    INTEGER NOT NULL,
  atom_count   INTEGER NOT NULL,
  has_3d       INTEGER NOT NULL CHECK (has_3d IN (0, 1)),
  preview_kind TEXT NOT NULL,
  elements     TEXT NOT NULL CHECK (json_valid(elements)),
  PRIMARY KEY (source_id, structure)
) STRICT, WITHOUT ROWID;

CREATE TABLE structure_atoms (
  source_id  TEXT NOT NULL,
  structure  INTEGER NOT NULL,
  atom_index INTEGER NOT NULL,
  element    TEXT NOT NULL,
  x_angstrom REAL NOT NULL,
  y_angstrom REAL NOT NULL,
  z_angstrom REAL NOT NULL,
  PRIMARY KEY (source_id, structure, atom_index),
  FOREIGN KEY (source_id, structure) REFERENCES structures(source_id, structure) ON DELETE CASCADE
) STRICT, WITHOUT ROWID;

CREATE TABLE vibration_modes (
  source_id           TEXT NOT NULL,
  structure           INTEGER NOT NULL,
  position            INTEGER NOT NULL,
  mode_id             TEXT NOT NULL,
  mode_index          INTEGER NOT NULL,
  frequency_cm1       REAL NOT NULL,
  kind                TEXT NOT NULL CHECK (kind IN ('imaginary', 'real', 'unknown')),
  reduced_mass_amu    REAL,
  force_constant      REAL,
  ir_intensity_km_mol REAL,
  raman_activity      REAL,
  origin              TEXT NOT NULL CHECK (origin IN ('cclib', 'rxncanvas-text')),
  PRIMARY KEY (source_id, structure, position),
  FOREIGN KEY (source_id, structure) REFERENCES structures(source_id, structure) ON DELETE CASCADE
) STRICT, WITHOUT ROWID;

CREATE TABLE vibration_displacements (
  source_id     TEXT NOT NULL,
  structure     INTEGER NOT NULL,
  mode_position INTEGER NOT NULL,
  atom_index    INTEGER NOT NULL,
  dx            REAL NOT NULL,
  dy            REAL NOT NULL,
  dz            REAL NOT NULL,
  PRIMARY KEY (source_id, structure, mode_position, atom_index),
  FOREIGN KEY (source_id, structure, mode_position) REFERENCES vibration_modes(source_id, structure, position) ON DELETE CASCADE
) STRICT, WITHOUT ROWID;
