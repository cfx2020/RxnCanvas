---
doc_type: design
slug: single-project-sqlite-design
status: reference
summary: SQLite 数据模型与前期实验记录；已按 OneDrive 完整快照方案实施，当前状态见架构及实施验证
tags: [desktop, persistence, sqlite, performance, design]
date: 2026-11-25
---

# 单项目 SQLite 存储设计（提案）

> **2026-11-26 实施更新：用户已授权实施，SQLite 已接入产品。** 当前现状以 [架构文档](../../.codestable/architecture/ARCHITECTURE.md)、[实施验证](sqlite-storage-verification.md) 和代码为准。本文保留基线 `6656ecb` 时的数据模型讨论与实验，不作为现状或新增待办清单；下文“当前代码”均指当时核对的版本。

> **项目必须通过 OneDrive 同步。** 已实施的保存与会话契约见 [OneDrive 方案](../../.codestable/roadmap/single-project-sqlite/drafts/onedrive-design.md)。本文第 6、9、10 节的原地写用户文档及相应测试是旧候选实验；“暂不支持同步盘”和接受 Windows 长期占用用户文档的建议不适用。跨设备同步完成与 Windows 验收仍未完成，不能用本机保存通过代替。

## 1. 结论

把 `.rxncanvas` 改成**一个 SQLite 数据库文件**，后缀不变：

- 用户仍可在 OneDrive 中保存、打开和同步这个文件；推荐将编辑数据库复制到本地会话目录，保存时发布完整、一致的单文件快照，不在 OneDrive 中执行数据库写事务。
- 原始日志和图片按原字节压缩后放进库里（SQLite 官方的 `sqlar` 表约定）。保存快照需要复制这些压缩字节，但不必重新压缩已有日志。
- 打开时先取得完整的本地数据库副本，再从副本读取图谱和来源摘要；原子坐标、振动、原始日志的展开按需进行。本地复制及云端下载仍有开销。
- 不保留 ZIP 读写，不做兼容层。

OneDrive 同步是用户已明确的要求；具体保存流程、失败语义、版本冲突和验收见专项草案。其余未获批准的选择仍见第 14 节。

## 2. 解决什么，不解决什么

目标是存储这一段：避免打开时解压全部日志、减少结构化数据整体编解码、复用已有压缩日志。OneDrive 方案每次发布仍写出完整文档，不能再承诺用户文件只改几个页；收益要重测。

不解决、也不会因此变快的：化学解析（Python/cclib）、节点缩略图的结构感知与 2D 布局、3D 绘制、React 渲染。画布首屏仍要为每个没有手工结构的节点算一次结构，这部分和存储格式无关。

已有的存储层测量见 15.1。接入后的整机打开时间、保存按钮响应、应用内存都**没有测过**，本文不承诺倍数。

## 3. 现状核对

以下均已对当前工作树的代码核对。

| 环节 | 现在的做法 | 位置 |
|---|---|---|
| 文档 | ZIP：`.rxncanvas/project.json`、`.rxncanvas/manifest.json`、`exports/manifest.json`、`sources/*` | `web/electron/project-store.cjs`、`project-archive.cjs` |
| 打开 | 整包解压到 `<userData>/document-workspaces/…`，逐条校验 CRC，再给每个来源算 SHA-256（Node 一遍，Python `project.validate` 又一遍），整份 JSON 交给 renderer | `project-documents.cjs:62-92`、`main.cjs:1702-1724` |
| 保存 | renderer 每次发整份 JSON；main 重写工作区状态并重写整个 ZIP，未变来源复用压缩数据但仍复制字节 | `appRuntimeEffects.ts:251-320`、`project-store.cjs:926-962` |
| 保存语义 | 显式保存；另存为成功后才切换目标；失败保留旧文件；自动保存默认关闭；"已修改"是内容比较，撤销回已保存状态即为未修改 | `useProjectSaving.ts`、`projectDocumentState.ts` |
| 撤销 | 当前画布最多 30 步的整份内存快照，切换画布或项目即清空，不落盘 | `canvasEditHistory.ts`、`App.tsx` |
| 原始文件 | 解析、外部查看器、哈希都只认磁盘路径 | `engine.py:368-406`、`main.cjs:1252-1284,1665-1698` |
| 没有的东西 | 单实例锁、跨进程锁、fsync、worker 线程、崩溃恢复、陈旧会话目录清理 | `main.cjs`、`project-store.cjs` |

真实样本 Ni-fxc 的结构化内容（从固定快照统计）：154 个来源、4 个画布、93 个节点、92 条边；12,398 个原子；18,139 个振动模式，其中只有 76 个结构的第 0 个模式带位移（6,198 行）；没有图片标注；只有 1 个节点带手工结构（KET 24 KB）。

已经没有功能依赖的持久化内容：`manifest.json`（三处写出、形状各不相同、没有读取方）；`exports/manifest.json`（报告实际保存到用户选的路径，只有 Python 校验会读它并给出没人显示的警告）；`importLedger`（由来源和节点推导，renderer 不读）；`SourceFile.preview`（新导入恒为空串）；Python 的 `project.open`、`project.save`（产品不调用）；能量表里 6 个没有任何生产者的字段。

## 4. 方案总览

```mermaid
flowchart LR
  R[renderer<br/>图谱状态 + 来源摘要<br/>按需缓存的详情] -->|变更集 / 读请求| P[端口<br/>ProjectDocumentPort]
  P -->|Electron IPC| W[存储 worker<br/>node:sqlite]
  P -->|回环 HTTP<br/>浏览器预览| W
  W --> L[(本地工作数据库<br/>图谱行 + 来源行 + sqlar)]
  L -->|保存时生成完整快照| D[(OneDrive 的 .rxncanvas)]
  W --> S[(会话暂存库<br/>未保存的新来源)]
  W --> M[物化目录<br/>原始日志只读副本]
  M --> PY[Python 解析 / 外部查看器]
```

| 选择 | 推荐 | 不选的做法与原因 |
|---|---|---|
| 文件组织 | 每个项目一个 SQLite 文件，静止时没有旁路文件 | 目录包：不是单文件。库加外置日志：两个文件，携带时会丢一半。跨项目索引库：不在目标内 |
| 原始日志、图片 | 压缩后作为 BLOB 存进同一个库 | 见 5.6 |
| 保存方式 | 本地工作数据库加完整快照发布，见 OneDrive 专项草案 | 不在同步目录的用户文件上执行数据库写事务；发布开销随文件大小增长 |
| 日志模式 | 回滚日志（DELETE） | WAL：一直带 `-wal`/`-shm` 旁路文件，且模式写进文件头 |
| 驱动 | Node 内置 `node:sqlite`，不增加任何依赖 | `better-sqlite3`：13 版起自带预编译二进制，但仍是一个原生运行时依赖，`.node` 文件要放在 `app.asar` 之外；它在 Electron 43 上是否免重编译未验证。项目目前没有任何原生 Node 依赖 |
| 线程 | 主进程里的一个 worker 线程 | 直接在主线程：接口全同步，压缩导入、另存为、全量校验会卡住窗口和菜单；Electron 的性能指南明确要求不要用长操作阻塞主进程，CPU 密集的活优先用 worker 线程。`utilityProcess`：也能用（已实测），但它是 Electron 专有接口，开发服务那一端还得另写宿主 |
| 浏览器预览 | 由开发服务用同一个存储模块提供，走回环接口。浏览器预览本来就靠开发服务做解析，单独托管的静态页面没有解析能力 | 浏览器内嵌官方 WASM SQLite：多一套实现和约 1.5 MB 的依赖（`sqlite3.wasm` 0.9 MB 加 JS 胶水代码 0.66 MB，未压缩）；官方给的做法是把整个文件读进 32 位 WASM 内存再导出，导出时还要再复制。浏览器不再支持文档：丢功能 |
| 领域映射 | 对象与行的互转、排序键、差异都是 TS 纯函数，两端共用 | 在 main 的 CJS 里再写一遍规范化（现在 `slimParseForPersistence` 就是这种重复） |

运行时已在产品实际使用的 Electron 43.8.12 上确认：自带 Node 24.22.1、SQLite 3.53.4，`require("node:sqlite")` 无实验性警告；在真正的 Electron 主进程、它创建的 worker 线程、`utilityProcess` 里都能建库读写。

`node:sqlite` 的成熟度要说清楚：Node 24 文档标的是"候选发布"（Stability 1.2），不是稳定；"标为稳定"的改动 2026-11-22 已合入 Node 主干但还没有发布。Electron 历史上有一个版本（37.2.0）漏带过这个模块。所以调用只收在一个文件里，打包后的冒烟测试要包含"能打开一个库"。

## 5. 文件内部结构

### 5.1 规则

1. 一个领域对象一行，科学数值一个字段一列。不存整份 JSON；只有三处短的 id 列表和元素符号集合用 JSON 文本列。
2. 大内容和常改的小字段分表。同一行里放着 200 KB 文本时，只改等长的坐标是 2 个页，一改名让行长度变化就重写 52 个页；把大文本分到另一张表后，怎么改都是 2 个页（104 页的合成小库实测）。所以手工结构、图片、原始日志都不和节点的名称、位置放在同一行。
3. 图谱表的约束不比领域规范化器更严，否则会出现"领域认为合法、保存却失败"。有一处需要实现时收紧规范化器来对齐：电荷、自旋多重度、基函数数、来源对象序号现在只保证是有限数，表里是 `INTEGER`；它们本来就是整数，引擎输出的也是整数，规范化时把非整数当无效值处理。来源表的约束在**导入时**生效：解析结果不符合契约，这个文件导入失败并提示，不会拖到保存时才出错。
4. 外键只用于"谁装着谁"（画布装节点、来源装解析结果）。领域层本来就允许悬空的引用（节点指向来源、边指向节点、零点节点）只是普通列，不加外键。
5. 列名带单位；单位随行变化的另有单位列。
6. 文件头：`PRAGMA application_id = 0x52584E43`，`PRAGMA user_version = 1`。建库的**第一条**语句必须是 `PRAGMA auto_vacuum = FULL`，写过任何内容之后再设不会生效（实测）。

### 5.2 表定义

下面这份 DDL 已用 Ni-fxc 固定快照的结构化内容跑通（见 13.2）。Ni-fxc 没有校正项、解析警告和标注，每个来源也只有 1 个候选，所以这几张表和多候选路径另用一个合成小项目走了一遍。实现时这份 DDL 是唯一来源：存成一个 `.sql` 文件，main 直接读，浏览器端和测试用 Vite 的 `?raw` 引入。改动任何一个字符都要升 `user_version`。

```sql
CREATE TABLE project (
  id               INTEGER PRIMARY KEY CHECK (id = 1),
  label            TEXT NOT NULL,
  energy_source    TEXT NOT NULL CHECK (energy_source IN ('gas', 'solution')),
  baseline_node_id TEXT,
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
  PRIMARY KEY (canvas_id, id),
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
```

### 5.3 表与领域类型的对应

| 分组 | 表 | 对应的领域类型 | 谁写 | 何时读 |
|---|---|---|---|---|
| 图谱（可编辑） | `project` | `ProjectSummary.label`、`ProjectEnergySettings`、活动画布 | renderer 变更集 | 打开 |
| | `canvases` | `RxnCanvasProjectCanvas` 的标签、视口、选择 | 同上 | 打开 |
| | `nodes` | `FlowNode`（不含手工结构和校正项） | 同上 | 打开 |
| | `node_corrections` | `EnergyCorrection` | 同上 | 打开 |
| | `node_structures` | 手工结构 KET、Molfile、CDXML | 同上 | 打开 |
| | `edges`、`barriers` | `FlowEdge`、`FlowBarrier` | 同上 | 打开 |
| | `annotations` | `CanvasAnnotation`，图片只存引用 | 同上 | 打开 |
| 来源摘要 | `sources` | `SourceFile` 的名称、类型、状态、大小、校验值 | 导入时一次；排序键随保存更新 | 打开 |
| | `source_parses` | `SourceParseResult` 的标量与能量摘要 | 导入时一次 | 打开 |
| | `candidates` | `ParseCandidate`（解析候选） | 导入时一次 | 打开 |
| | `parse_warnings` | `ParseWarning` | 导入时一次 | 打开 |
| | `structures` | `CoordinatePreview` 的原子数等表头 | 导入时一次 | 打开 |
| 详情 | `structure_atoms` | `CoordinateAtom` | 导入时一次 | 按需 |
| | `vibration_modes` | `VibrationalMode`（不含位移） | 导入时一次 | 按需 |
| | `vibration_displacements` | `VibrationDisplacement` | 导入时一次 | 按需 |
| 原始字节 | `sqlar` | 原始日志 `sources/<来源id>/<原文件名>`；图片 `images/<sha256>.<扩展名>` | 导入、插图时一次 | 按需 |

`project.active_canvas_id` 和 `canvases` 的视口、选择列是视图状态：照常保存，但不算"已修改"，和现在一致。

摘要预览与候选预览相同时，两者指向同一个 `structures` 行，取代现在 JSON 里的 `{candidateIndex}` 引用写法。

Ni-fxc 的结构化内容装进这套表后是 4.2 MB，最大的三张都是详情表：振动模式 2.2 MB、原子 1.0 MB、位移 0.5 MB。

### 5.4 稳定 ID 与排序

- 行的身份就是领域对象现有的 id，不引入代理键：画布 `id`；节点、边、能垒、标注是 `(canvas_id, id)`；来源 `id`；候选是 `(source_id, position)`。候选用数组位置而不是 `candidate_id`，因为 `candidate_id` 允许重复，这与现有 `candidateIndex` 语义相同。
- 节点主键带 `canvas_id`，所以两个画布上出现相同节点 id 不冲突，删画布时整画布级联删除。
- **同一个列表里 id 必须唯一**（节点、边、能垒、标注在同一画布内，校正项在同一节点内），映射函数遇到重复直接报错，不静默合并。代码阅读发现候选登记路径生成节点 id 时没有查重（`importLayout.ts:4-16`、`importNodes.ts:19`），同一候选登记两次可能得到相同 id；这一点尚未运行确认，是切换前必须先查清并修掉的前置问题。粘贴路径已经有项目级查重（`canvasClipboardState.ts:87-90`），照它做即可。
- 顺序是数据：节点顺序决定叠放和能量默认零点，画布顺序是标签页顺序，来源顺序是侧栏顺序。每个列表用 `position REAL` 作排序键，只要求能排序，不要求连续。由映射函数对照上一次保存的行分配：仍然有序的保持原值，新增或挪动的取相邻两项的中间值，放在头尾则加减 1。实测删除一个节点不会改写后面的节点行；把已删除的节点撤销回中间位置，节点表只写这 1 行（它的连线另算）。如果直接用数组下标，删一个节点会连带重发后面 46 个节点。
- 项目没有持久化 id。领域里的 `project.id` 今天在重复打开时就会被重新生成，不是文档身份，改为打开时现分配。

### 5.5 单位、能量基准、校正来源

| 数据 | 列 | 单位或含义 |
|---|---|---|
| 能量表 | `egas_hartree`、`ggas_hartree`、`ggas_1m_hartree`、`esol_hartree`、`gsol_hartree` | Hartree |
| 基函数数 | `gas_basis_functions`、`sol_basis_functions` | 个数 |
| 标准态校正 | `standard_state_correction_hartree` | Hartree。引擎当前写入固定值 0.003019，逐行记录而不是隐含 |
| 节点与候选能量 | `energy_gas`、`energy_solution` + `energy_unit` | 单位取 `energy_unit`，只允许 `hartree`、`kcal/mol` |
| 校正项 | `node_corrections.value` + `unit` + `kind` + `note` | 单位取 `unit`；`kind` 和 `note` 记录来源 |
| 能量基准 | `project.energy_source`、`project.baseline_node_id` | 气相或溶液；零点节点，空表示由图谱推导 |
| 系数 | `nodes.coefficient` | 无量纲，不为 0，空表示 1 |
| 坐标 | `x_angstrom`、`y_angstrom`、`z_angstrom` | Å |
| 频率 | `frequency_cm1` | cm⁻¹，虚频为负 |
| 约化质量、红外强度 | `reduced_mass_amu`、`ir_intensity_km_mol` | amu、km/mol |
| 力常数、拉曼活性、位移 | `force_constant`、`raman_activity`、`dx`/`dy`/`dz` | 解析器给出的原值。代码没有声明单位，本设计也不替它声明 |
| 解析来源 | `parser_id`、`parser_version`、`parsed_sha256` | 哪个解析器、哪个版本、依据哪份字节 |
| 原始文件 | `sources.sha256`、`byte_size`；`sqlar.sz` | 原始字节的 SHA-256 与长度 |

输出单位是本机偏好，不进文档，和现在一样。

两个容易被"顺手修掉"的命名问题，本设计保持原样：Gaussian、ORCA 解析结果里的 `energy_solution` 实际是气相热自由能；`esol_hartree`、`sol_basis_functions` 是按文件名后缀判断后填的。改名或改语义属于领域决定，不在存储改造里做。

浮点数按 IEEE 双精度原样往返（已测；唯一例外是负零读回成零）。SQLite 会把 NaN 存成 NULL、接受 Infinity，所以"必须是有限数"仍由领域规范化器保证，映射函数遇到非有限数直接报错。

### 5.6 原始日志和图片为什么放进库里

- **单文件携带**：复制一个 `.rxncanvas` 就带走全部内容，和现在一样。
- **不重压**：一个文件一行，导入时压缩一次。以后保存、增删别的来源都不动它。在 90 MiB 的文档上新增一个来源只改动 171 个页，删除一个只改动 306 个页（文档共 23,252 页），其他来源逐行未变。这里的字节是随机数据，充当压缩日志的替身。
- **按需访问**：读一行就是读一个文件。原型测得取出并校验一个 3.1 MB 的日志约 7 ms。
- **原字节**：存 zlib 压缩流，`sz` 是原长度；压缩后不变小的（PNG、JPEG）原样存放，`sz` 等于数据长度。这正是 SQLite 官方 `sqlar` 归档的约定，所以不装 RxnCanvas 也能用系统自带的 `sqlite3 Study.rxncanvas -Ax` 把所有原始文件解出来。已用 macOS 自带的 sqlite3 3.54.0 验证解出的字节与原文件一致。
- **体积**：原型里 SQLite 文件比 ZIP 大约 1.4%（91.07 对 89.85 MiB）。
- **上限**：SQLite 单个值上限是 10 亿字节（本机实测：多 1 个字节即报错）。引擎的单文件上限 512 MiB 不压缩也放得下，不用分块。`node:sqlite` 读写 BLOB 是整块进内存，几百 MB 的单个日志会短时占用同量级内存，这是已知限制。
- **图片去重**：图片名是内容哈希，同一张图插入两次只存一份。标注行只有 300 字节左右的引用，移动图片只改 2 个页；现在的做法是每次把整段 base64 重新序列化。

SQLite 官方资料并不支持"大 BLOB 放库里读得更快"：它自己的测试是 100 KB 以上外置文件读得更快。这里选内置的理由是单文件和不重压，不是读取速度。

### 5.7 不再持久化的内容

`manifest.json`、`exports/` 及其清单、`importLedger`、`SourceFile.preview`、顶层的活动画布副本（`nodes`、`edges`、`barriers`、`viewport`）、`savedAt`、`project.id`、`project.meta`、会话路径 `sourcePath` 与 `storedPath`、能量表里没有生产者的 6 个字段（`ggasShermoHartree`、`ggasShermo1mHartree`、`sgauTran`、`swhitTran`、`entropyDelta`、`entropyCorrectionHartree`）。这 6 个字段在 Ni-fxc 的节点、解析结果、候选里全部为空。

振动位移沿用现在的规则：只存每个结构第 0 个模式的位移，其余模式只存元数据，要看时从库里的原始日志重新解析。表结构本身允许任何模式带位移。全部存下来的代价按 Ni-fxc 算是 170 万行，按现有行格式约 135 MiB，比全部压缩日志还大，而界面只能播放第 0 个模式。

## 6. 保存语义与生命周期

本节保留此前原地事务候选的流程和探针说明。新的保存与会话契约见 OneDrive 专项草案；本节的用户文档连接、失败回滚和外部修改策略不可直接套用。

### 6.1 "直接改原文件"和"保存"是什么关系

三种做法：

| 做法 | 用户文件何时变化 | 评价 |
|---|---|---|
| 甲：每次编辑立刻写库（原型里 `moveNode` 的写法） | 每次编辑 | **不采用**。没按保存文件就变了；"不保存"无法丢弃；撤销回原状也不再是"未修改" |
| 乙：编辑留在内存，保存时一次事务写入差异 | 只在保存、自动保存 | **推荐** |
| 丙：编辑留在内存，保存时整文件写到临时文件再原子替换 | 只在保存、自动保存 | 备选。最稳，但开销随文件大小增长 |

乙之下的用户语义和现在完全一样：

- "已修改" = 下面任一条成立：图谱行与上次保存的不同（活动画布、视口、选择这几个视图列不算）；来源列表的成员或顺序与上次保存的不同；列表里有还没提交的暂存来源（新增或替换）。仍是内容比较，撤销回已保存状态就不是已修改。
- "保存" = 把差异作为一次事务提交。要么全部生效，要么文件不变。
- "不保存" = 丢掉内存里的编辑和暂存的新来源。用户文件的内容没有被改过。
- 撤销、重做只改内存，不经过存储（见 7.7）。

乙和丙的差别只在"保存"这一步怎么落盘：

| | 乙：原地事务 | 丙：整文件重写后替换 |
|---|---|---|
| 改动的文件页（不含回滚日志的写入） | 小改动 2 到 20 个页 | 整个文件 |
| 保存耗时（存储层，移动一个节点） | 约 14 ms，90 MiB 和 180 MiB 的文档上相同 | 90 MiB 约 219 ms，180 MiB 约 429 ms，随文件大小增长 |
| 保存期间磁盘多占 | 一个日志文件：改图谱、加来源时几十 KB；删来源时要挪动它后面的页，日志可以接近被挪动的数据量（评审实测从 12 MB 的文档删 4 MB，日志 8 MB） | 一倍文件大小 |
| 用户目录里的旁路文件 | 保存期间有 `<文件>-journal`：小改动约 15 ms，一次增删很多来源时更久；崩溃后可能留到下一次保存（6.8） | 从来没有 |
| 会话期间是否一直打开用户文件 | 是 | 是，但只读（按需读详情和原始字节），替换文件前关闭 |
| 同步盘、网络盘 | 有风险，未验证（见第 10 节） | 写入方式与今天相同（临时文件加改名）；读取同样是按需读用户文件 |
| 自动保存 | 便宜 | 每次都重写整个文件 |

表里的耗时是这样量的：文档装的是 Ni-fxc 的真实结构化内容，每个来源配 590 KB 随机字节充当压缩日志（154 个来源 90 MiB；把来源复制一倍到 308 个，180 MiB）；乙走 6.5 的流程，丙走 6.6 的流程，各 5 次取中位数。只是存储层，不含 renderer 和 IPC。丙是整份重写：`VACUUM INTO` 逐页复制，Node 的 `fs.copyFile` 在 macOS 上也不做克隆。APFS 自己支持克隆（本机 `cp -c` 复制 87 MiB 约 2 到 3 ms），本设计没有采用，也没有测过用它做保存；Windows 未核对。

推荐乙：它是唯一真正做到"只保存变化数据"的做法，也让自动保存变得便宜。代价是在同步盘和网络盘上有 SQLite 官方明确警告的风险，这部分没有验证。

两种做法共用同一套代码：乙的"另存为"本来就要"复制、应用差异、原子替换"，丙只是把普通保存也走这条路。以后如果验证发现某类文件系统不能原地写，把保存改走另存为那条管线即可。但现在**不**预先做这个开关，也不做运行时自动切换。

### 6.2 会话里有什么

每个打开的项目一个会话：

- 一条到用户文件的连接。未命名项目没有。
- 一个会话暂存库。结构与文档完全相同，只放"已导入、还没保存"的来源。在会话目录里，不在用户目录。
- 一个物化目录，放给 Python 和外部查看器用的原始文件只读副本。
- renderer 内存里的图谱状态、来源摘要、按需取来的详情缓存。

规则只有一条：**除了保存和另存为，任何操作都不改用户文件的内容。** 打开时有两件事会动到文件，但都不改变内容：回滚上次崩溃留下的半截事务；把被别的工具改成 WAL 的文件改回回滚日志模式（改文件头里的几个字段，并把还留在 `-wal` 里的页写回主文件；不改变任何已提交的内容）。

### 6.3 打开

1. `stat` 确认是普通文件。`node:sqlite` 默认会把不存在的路径建成空库（实测），所以凡是打开已有文件，都用带 `mode=rw` 的 `file:` URL 打开，路径不存在时直接失败而不是新建（评审实测）。同时按设备号加 inode 判重（用 bigint 取值，Windows 上普通数值会丢精度）：本进程已经打开了同一个文件，就返回已有会话。路径相同而 inode 不同，说明文件在打开期间被整个换掉了：已有会话按 6.9 标记为"文件被替换"，这次打开按新文件另开一个会话。只比路径不够，同一个文件可以经符号链接或硬链接换个路径进来（实测 `realpath` 认不出硬链接），而 SQLite 文档把"同一个库用不同名字打开"列为损坏原因。`stat` 不打开文件，是安全的。
2. 用 `fs` 读文件头 100 字节：SQLite 魔数、`application_id`、`user_version`。不符就拒绝，此时还没有用 SQLite 打开过，文件不会被改动。ZIP 文件在这一步被识别，提示"这是旧的 ZIP 格式文档"。有了第 1 步的判重，这次读取不会落在本进程已打开的文件上。例外：旁边有 `<文件>-journal` 且以回滚日志的魔数开头时跳过这一步，先让 SQLite 打开并恢复，再用 PRAGMA 查这两个值。崩溃可能正好把文件头写坏，而日志里有完好的那一页（评审实测）。
3. 以可写方式打开。上次崩溃留下的热日志在这里自动回滚；只读连接做不到这一点，会直接报错（实测）。所以只读文件旁边留着热日志时打不开，要先让它可写一次。
4. 设置连接参数（第 8 节）。
5. 校验 `sqlite_schema` 指纹，文档里多出触发器、视图、表、索引或多一列都会被拒绝（实测这五种都会改变指纹，只改数据不会）。按第 8 节核对库里的名字和上限，并确认每个来源都有对应的 `sqlar` 行。这些检查都通过之后，发现是 WAL 模式才改回 DELETE，改不回则拒绝；被拒绝的文件因此不会被动过。
6. 在一个读事务里读概览并返回。`PRAGMA data_version` 是这个事务里的第一条语句，记下它，连同第 1 步取到的设备号、inode 和概览行的哈希。
7. 后台开始全量校验（7.2），不阻塞首屏。

文件或所在目录只读时能打开，保存被拒，界面提示另存为（macOS 实测：写入被拒，另存到别的目录成功）。

启动恢复多个最近项目时每个都只走以上步骤，不再逐个解压全部日志。打不开的按原因处理：文件不存在或不是普通文件，从最近项目里移除，和现在一样；是旧 ZIP 格式或暂时被占用的，留在最近项目里，恢复结束后在界面上列出没能打开的文件和原因。现在的做法是一律静默移除，照搬的话切换后第一次启动会把最近项目清空。

### 6.4 新建与首次保存

新建项目只有会话和暂存库，没有文档。首次保存走另存为的管线（6.6）。

首次保存不再现场压缩全部日志。原型的首次保存在 154 个来源时约 14 秒，308 个时约 26 秒，是因为在保存时压缩全部原始文件；本设计把压缩放到导入时逐个文件在 worker 里做。总工作量没有减少，只是前移并摊开。首次保存本身只是把暂存库里已经压缩好的内容搬进文档：每个来源配 590 KB 随机字节时，154 个来源 0.40 秒，308 个 0.69 秒（各一次，存储层）。导入时压缩真实日志的耗时**没有测**。

### 6.5 普通保存与自动保存

保存是文档连接上的一次事务：

1. 前置检查：没有进行中的导入。会话自己记着"字节已暂存、来源行还没到"的导入个数，不为零就拒绝保存并提示等待导入完成；renderer 一侧现有的检查保留。
2. 附加暂存库：`ATTACH DATABASE ? AS staging`，路径用参数绑定。然后写明库名：`PRAGMA staging.journal_mode = MEMORY; PRAGMA staging.synchronous = OFF`。暂存库丢了无所谓，不能为它付 fsync；而且 `BEGIN IMMEDIATE` 会在每个附加的库上都开写事务，暂存库保持默认设置的话，提交时用户目录里会多出一个 `<文档>-mj…` 主日志文件（两种情况都已实测）。这两条 PRAGMA 不带库名就成了另一回事：前一条会把用户文档也改成内存日志，后一条只改用户文档（评审实测）。所以开事务之前断言 `main.journal_mode` 是 `delete`、`main.synchronous` 是 3，不是就中止保存。
3. `BEGIN IMMEDIATE`；`PRAGMA defer_foreign_keys = ON`。拿到写锁之后第一件事是比较 `data_version`。在事务里查才没有空窗，此后别人无法提交（实测）。值变了不等于内容变了：另一个实例保存到一半崩溃，本会话替它回滚之后，文件与原来逐字节相同，值却动了。所以值变了就在这个事务里重算概览行的哈希（里面有每个来源的 `sha256`）：和记下的一样，更新记下的值继续保存；不一样，回滚并走 6.9。
4. 来源：来源列表有变化时（增、删、替换、调顺序），变更集带上**保存后应有的全部来源**；没变化就不带，这一步整个跳过。带了列表时：不在列表里的，删掉它的行和字节；在列表里而文档里没有的，从暂存库整体复制（`sqlar` 行加 8 张来源表）；暂存库里有同 id 的视为替换，先删后复制；然后更新排序键。列表里有而文档和暂存库都没有的，报错回滚，等同现在的"原始文件不可用，请重新导入"。最后逐个核对：文档里每个来源的 `sha256` 必须等于列表里带的值，不等说明这个来源已经不是本会话读到的那一份，报错回滚并点名。
5. 写入新图片。
6. 图谱：只接受 8 张图谱表，列名以库内表定义为白名单，先删后写。写入用 `INSERT … ON CONFLICT DO UPDATE`。**不能用 `INSERT OR REPLACE`**，它是先删后插，会触发级联删除，把节点的手工结构一起删掉。
7. 删掉不再被任何标注引用的图片。
8. `COMMIT`。失败时取 `PRAGMA foreign_key_check` 作诊断信息，然后 `ROLLBACK`。
9. 提交成功后，在**一个**事务里把已提交的来源从暂存库删掉：先删 `sources` 行，再删 `sqlar` 行，顺序反了会违反外键。这一步失败不影响已经完成的保存，下次保存会把这些来源当作替换再复制一遍，结果仍然正确。

第 9 步和第 2 步是验证时实际踩到的两个坑：不清暂存，下一次保存会把所有来源删掉重插一遍，移动一个节点从改 2 个页变成改几百个页；清理时逐条提交且带 fsync，首次保存慢了几十倍。这两组读数出自修复前的运行，没有单独存档。

自动保存就是同一个保存，条件不变：开关默认关闭，只对已有目标的文档生效，不弹对话框。自动保存默认值本设计不改。

新方案多了三种"保存一定失败"的持续状态：文件只读、已在外部被修改、文件被替换。处于这些状态时自动保存不触发，界面用一条常驻提示说明原因；"另存为"和"重新打开"只在用户手动保存或点这条提示时出现。"文件正被占用"是暂时的，自动保存遇到就放弃这一次，下次编辑后再试，不报错。

### 6.6 另存为

另存为写的是**完整的图谱**，不是差异：renderer 发出全部图谱行，存储先清空 8 张图谱表再写入。这样新文件的图谱一定等于用户眼前的状态，不依赖"上次保存的行"和文件内容是否还对得上。图谱很小，这样做不贵。

1. 取得目标路径。目标在本进程里已作为另一个项目打开则拒绝，沿用现有规则（按 6.3 的方式判断是不是同一个文件）。目标就是本会话当前的文档时（另存为对话框默认填的就是它）：会话正常，按 6.5 做普通保存；会话已标记"外部修改"，照常写临时文件，改名之前先关闭自己的连接（Windows 上不关就改不了名）；改名失败就保留临时文件、告诉用户它在哪，并重新打开原文件，重新打开后的会话仍带着"外部修改"的标记，不会原地保存。会话已标记"文件被替换"时不要关连接：它是本会话内容的唯一来源，POSIX 上改名也不需要它关闭。
2. 目标旁边不能留着旧的 `<目标>-journal`、`<目标>-wal`、`<目标>-shm`。改名之后 SQLite 会按文件名把它们当成新文件的日志；评审实测过，留着旧 `-wal` 时另存为报成功，下一次打开却被旧文件的内容覆盖。有任何一个存在，就用 SQLite 以 `mode=rw` 打开目标、读一次、关闭，让 SQLite 自己把它们清掉；之后还有残留，或者目标本身不存在，就拒绝，请用户换个名字。不要自己用 `fs` 去删。改名之前再查一遍这三个文件。
3. 在目标所在目录建临时文件。已有文档时对当前连接执行 `VACUUM INTO ?`，路径用参数绑定（拼进 SQL 文本的话，目录名里有一个单引号就会失败），得到一份一致、已压实的副本；未命名项目用 DDL 新建。
4. 打开临时文件（`journal_mode = MEMORY`、`synchronous = OFF`），在一个事务里清空图谱表，然后执行与普通保存相同的第 4 到 8 步。
5. `PRAGMA quick_check`，关闭连接，再用 `fs` 以可写方式（`r+`）打开临时文件做一次 fsync（Node 在 macOS 上走 `F_FULLFSYNC`；Windows 上只读句柄不能 fsync）。这时已经没有 SQLite 连接开着这个临时文件，用 `fs` 是安全的。
6. `rename` 到目标，再 fsync 目标所在目录（Windows 跳过）。
7. 成功之后才切换：先打开新文件并读回概览，成功后再关闭旧连接、清理暂存库里已提交的来源。

第 1 到 6 步失败时删除临时文件，会话留在原文档或保持未命名，暂存库不动。第 7 步失败时新文件已经写好，会话留在原文档，并告诉用户新文件在哪。原文档在整个过程中只被读取。

这条管线已用固定快照的内容走通：带着一处未保存的编辑和一个未保存的新来源另存为，原文件逐字节不变，新文件读回来等于会话里的状态；在复制完成之后注入一次失败，原文件不变，目标目录里不留临时文件。

复制正在使用的文档只能通过 SQLite（`VACUUM INTO`），不能用 `fs.copyFile`：SQLite 文档明确指出，同一进程里用普通文件接口打开再关闭数据库文件，会让 SQLite 在该文件上的 POSIX 锁全部失效。同理，存储模块之外的代码不得用 `fs` 读写已打开的文档，只允许 `stat`。

### 6.7 取消、不保存、关闭

- 保存对话框取消：什么都不发生。
- 关闭或移除项目时选"取消"：项目留着，状态不变。
- "不保存"：关闭连接，删除会话目录。用户文件的内容没有被改过。
- 保存失败：事务回滚，文档与保存前**逐字节相同**（实测），旁边没有日志文件，暂存库不动，项目保持已修改，可以重试。

### 6.8 崩溃与恢复

| 崩在哪 | 结果 |
|---|---|
| 没在保存 | 用户文件是上次保存的状态。未保存的编辑丢失，和现在一样。陈旧会话目录下次启动时清掉 |
| 保存提交中途 | 用户文件旁留下 `<文件>-journal`。下次以可写方式打开时由 SQLite 判断：主文件已经被写了一半的，按日志回滚；主文件还没动的，这个日志作废。两种情况下文档都是上一次完整保存的状态 |
| 另存为中途 | 目标目录可能留下一个 `.…tmp` 文件。原文档和目标都没动 |

第二种情况是这个方案最需要讲清楚的地方：**崩溃留下的日志文件必须和文档待在一起，直到下一次保存成功。** 回滚发生在下次打开时；作废的日志在打开之后还会留在原地，到下一次保存才被清掉。这期间只复制、只同步、只发送主文件，可能得到坏文件；也不要手工删除这个日志。本机的备份软件同理：恰好在保存期间拷走的那一份，要连同日志一起恢复才是好的。

实测：让一个子进程不停地保存，用 `SIGKILL` 随机杀掉，共 40 轮。20 轮留下需要回滚的日志，19 轮留下作废的日志，1 轮没有日志；每一轮重新打开后都是某一次完整保存的状态，`quick_check` 通过，下一次保存后日志消失。这证明的是进程被杀时的原子性，不是断电安全；断电没有模拟过。

本设计不做"恢复未保存的编辑"。现在也没有这个功能。

### 6.9 多窗口、多实例、外部修改

- 一个进程只有一个窗口，现状不变。同一个文件重复打开仍然只返回已有会话；判断方式从比路径加强为比设备号和 inode（6.3）。
- 应用没有单实例锁，两个实例可以同时打开同一个文件。这时由 SQLite 的文件锁保证不会写坏：写事务互斥，拿不到锁的一方在超时后收到"文件正被占用"，什么都不写。
- **别的程序改过文件**：`PRAGMA data_version` 会变（本连接自己的提交不会让它变，另一连接、另一进程的提交会，实测）。存储的每次调用，无论读写，都先开事务，第一条语句取 `data_version` 比较，然后才读；一次调用内部看到的因此是同一个版本。值变了按 6.5 第 3 步的办法用概览哈希复核。不这样做的话，先读的概览和后读的详情可能来自不同版本（实测能读出对不上的结果）。发现变化后会话标记为"文档已在外部被修改"，不再允许原地保存，也不再信任之后读到的详情，用户选择"另存为"保住当前编辑，或"重新打开"放弃编辑。这时的另存为得到的是：用户眼前的图谱，加上文件里当前的来源。对方如果删掉了某个来源，或者用同一个 id 换成了别的内容，另存为会点名报错，而不是悄悄存一个不完整或对不上的文件。已用固定快照走通：对方改了节点、删了边，原地保存被拒，另存为的结果等于本会话的状态，对方的文件没有被动过；对方换掉同 id 来源后另存为被拒并点名，不留临时文件。
- **文件被替换、移走、删除**：这三种情况 `data_version` 不会变，要另外发现。每次调用开头 `stat` 一次路径，设备号和 inode 与打开时不同，或者路径不存在，就标记为"文件被替换"。即使漏过这一步，SQLite 也会在第一条写语句上报错（1032，文件已被移动）并拒绝写入，不会写进错误的文件；实现把这个错归到同一种状态。已打开的连接仍能读到原来的内容，所以另存为仍然可用（macOS 实测三种情况）。Windows 上走不到这一步：SQLite 打开文件时不允许别的程序删除或改名，见第 10 节。
- **抢救式另存为里的图片**：对方的保存可能已经清掉了某张图片，而本会话的图谱还引用它。`full` 保存时 renderer 把缓存里有的图片都带上；提交之前存储列出仍然找不到字节的图片标注，和缺失的来源一样点名报错，由用户决定是否去掉这些标注再存。

这和现在不同。现在外部替换会在下次保存时被**静默覆盖**，因为会话里有一整份解压副本。新方案没有那份副本，也不应该把自己的行级修改合并到别人改过的文件里，所以改为拒绝并让用户决定。

## 7. 读写接口

### 7.1 分层

| 层 | 内容 | 位置（建议） |
|---|---|---|
| 领域（TS 纯函数） | 对象与行互转、排序键分配、行差异、摘要与详情的类型 | `web/src/domain/projectRows.ts` |
| 端口（TS 类型） | 下面的 `ProjectDocumentPort` | `web/src/domain/projectDocumentPort.ts` |
| 存储核心（CJS，同步函数） | 建库、打开、读、暂存、保存、另存为、物化、校验；只认"行"，不懂化学 | `web/electron/project-database.cjs` |
| 驱动封装 | `node:sqlite` 的唯一接触点 | `web/electron/sqlite-driver.cjs` |
| 壳 | worker 宿主加会话管理；Electron IPC；开发服务回环接口 | `project-database-worker.cjs`、`project-documents.cjs`、`web/scripts/` |

存储核心不引入 Electron，能直接在 `node --test` 下跑。它不知道节点、能量是什么，只做"按表名和列名写行、读行"，所以领域规则只有 TS 一份。

所有打开的项目共用一个 worker，请求按到达顺序执行，同一个项目的保存自然是串行的。长任务要让路：压缩用流式 zlib（它在线程池里跑，不占 worker），全量校验一个文件一个文件地做，中间让别的请求插进来。否则一个大日志的导入会卡住另一个项目的保存。

驱动要单独封一层：最新 Node 文档里 `DatabaseSync` 已经是 `Database` 的弃用别名，升级 Electron 时只改这一个文件。

main 进程保持"只认行"，不去加载 TS 领域代码。Node 24 的类型擦除虽已稳定，但 Electron 没有对它作文档承诺，Vite 风格的源码也不能原样加载。

```ts
type Cell = string | number | null
type Row = Record<string, Cell>
type GraphTable =
  | "project" | "canvases" | "nodes" | "node_corrections"
  | "node_structures" | "edges" | "barriers" | "annotations"

type DocumentChangeSet = {
  full: boolean                                   // true：tables 是全部图谱行，存储先清空图谱表（首次保存、另存为）
  tables: Partial<Record<GraphTable, { upsert: Row[]; delete: Cell[][] }>>
  sources?: { id: string; position: number; sha256: string }[]  // 保存后应有的全部来源；来源没变化时省略，full 为 true 时必须给
  images: { name: string; bytes: Uint8Array }[]  // 文档里还没有的图片
}

type DetailPart = "atoms" | "modes" | "displacements"

interface ProjectDocumentPort {
  create(): Promise<{ session: string }>
  open(file: OpenTarget): Promise<{ session: string; filePath: string | null; alreadyOpen: boolean; overview: OverviewRows }>
  readSourceDetails(session: string, request: { sourceIds: string[]; parts: DetailPart[] }): Promise<SourceDetailRows>
  readImage(session: string, name: string): Promise<Uint8Array>
  importSource(session: string, source: ImportRequest): Promise<ImportResult>
  stageSourceRows(session: string, sourceId: string, rows: SourceRows): Promise<void>
  save(session: string, changes: DocumentChangeSet, options?: { saveAs?: boolean; automatic?: boolean }): Promise<SaveResult>
  reparseSource(session: string, sourceId: string): Promise<SourceParseResult>      // 重新解析原始文件；结果只给界面用，不写回
  openSourceExternally(session: string, sourceId: string): Promise<void>            // 仅桌面：交给外部查看器
  close(session: string): Promise<void>
}
```

renderer 不再接触任何会话目录里的路径，也不再收发整份 JSON。`OpenTarget` 在桌面是路径，在浏览器预览是上传的文件字节。`alreadyOpen` 为真时 renderer 只切换到已有项目，不用返回的概览覆盖没保存的状态，和现在一样。`automatic` 为真的保存在需要对话框时直接返回"已取消"，这是现有契约。

### 7.2 读取

**概览**（打开时一次）：全部图谱表，加上全部来源摘要表。包括所有画布的节点和边，因为它们很小，而且查重、对账、跨画布粘贴都要用。Ni-fxc 的内容是 813 行、444 KB，读取中位数约 1.5 ms；来源翻倍到 308 个时是 731 KB、约 2.4 ms。这只是存储层的 SQL 读取（热缓存，各 7 次），不含 6.3 的其他步骤、IPC 和行转对象。

**详情**（按需）：`readSourceDetails` 按来源 id 和需要的部分取。

| 谁要 | 取什么 | 什么时候 |
|---|---|---|
| 画布缩略图 | 当前画布上没有手工结构的节点对应来源的原子 | 概览返回后；切换画布时补取 |
| 结构对话框、3D 查看 | 该来源的原子、模式、位移 | 打开对话框 |
| 2D 编辑器 | 原子 | 节点没有手工结构时 |
| CDXML 导出 | 当前画布节点的原子；过渡态的虚频模式和位移 | 导出时 |

同样口径下：当前画布 39 个来源的原子 116 KB、1.4 ms；单个来源全部详情 0.34 ms；154 个来源全部详情 2.2 MB、约 21 ms，308 个时约 43 ms。可见在这个规模上，按需读坐标在存储这一层只省几十毫秒。它的意义是让打开的成本跟着"当前画布"走而不是跟着"项目有多少来源"走，以及 renderer 不必常驻全部详情；后一点对内存的影响**没有测**。打开时间的大头本来就不在这里，而在不再解压和校验 398 MB 原始日志。

类型上要把摘要和详情拆开：摘要里的结构只有原子数等表头，**没有** `atoms` 和 `vibrationModes` 字段。这样编译器能找出所有读详情的地方，不会把"没加载"误当成"没有坐标"。

**图片**：标注行带图片名，字节在显示该画布时取，按名缓存。

**后台全量校验**：打开后在 worker 里跑一次 `PRAGMA quick_check`，并把每个 `sqlar` 行解压后核对长度和 SHA-256。结果作为项目问题列表展示，不阻塞编辑，项目关闭即取消。原型的"完整打开"包含这项校验：154 个来源约 1 秒，308 个约 3 秒。

这改变了两个保证，要说明白。第一，现在任何一个条目的 CRC、长度或压缩流不对，文档直接打不开；新方案是文档能打开、能编辑，损坏的来源稍后出现在问题列表里，它的重新解析和外部打开被拒绝。第二，现在整份 `project.json` 也在 ZIP 的 CRC 保护之内；新方案的图谱行和来源摘要行只有 `quick_check` 的结构检查，没有内容校验，数值里的位翻转查不出来。

### 7.3 写入：变更集

renderer 保存时做三件纯函数的事：

1. 把当前内存状态转成行（带上按 5.4 分配的排序键）。
2. 和上次保存成功时的行逐表比较，得到要写的行和要删的主键。
3. 连同新图片一起发出去；来源有增删改时再带上"应有的来源列表"。

差异是**按状态比**的，不是操作日志。保存成功后把"上次保存的行"换成这次提交的行；保存期间发生的编辑仍然算已修改，和现在一样。

实测（存储层，6.5 的流程，`synchronous = EXTRA` 加 `fullfsync`）。文档是 Ni-fxc 的结构化内容加每个来源 590 KB 随机字节：154 个来源，90 MiB，共 23,252 页。

| 操作 | 发出的内容 | 变更集大小 | 改动的文件页 |
|---|---|---|---|
| 移动一个节点 | 1 个节点行 | 1 KB | 2 |
| 改名、改能量 | 1 个节点行 | 1 KB | 2 |
| 只平移视口或改选择 | 1 个画布行 | 0.3 KB | 2 |
| 写入 24 KB 手工结构 | 1 个结构行 | 24 KB | 11 |
| 移动带手工结构的节点 | 1 个节点行 | 1 KB | 2 |
| 加一条边 | 1 行 | 0.3 KB | 7 |
| 删一个节点及其连线 | 13 个删除加 1 个画布行 | 1.4 KB | 20 |
| 撤销回已保存状态后保存 | 无 | 0 | 0 |
| 新增一个来源（650 KB） | 来源列表 | 19 KB | 171 |
| 删除一个来源（590 KB，在文件中部） | 来源列表 | 19 KB | 306 |
| 替换一个来源 | 来源列表 | 19 KB | 284 |
| 插入 200 KB 图片 | 1 行，加图片字节 | 0.3 KB 加图片 | 57 |
| 移动这张图片 | 1 行 | 0.3 KB | 2 |

每次提交 11 到 23 ms，中位约 15 ms；没有变化时不到 1 ms。来源翻倍到 308 个、文档 180 MiB 时这些数字基本不变，只有来源列表变成 38 KB。来源列表只在来源有增删改时才带，每个来源约 120 字节。

"改动的文件页"数的是保存前后内容不同的页，不含回滚日志的写入，实际写盘量至少翻倍。数字不含 renderer 生成行与比较、IPC、界面刷新。重写内容完全相同的行不会弄脏任何页，所以"撤销回已保存状态"是 0 页。

说明：当前产品没有手动改节点能量的界面，节点能量由导入和来源对账写入。"改能量"在这里指这些路径改了节点行。

### 7.4 来源的导入、替换、删除

**导入**（桌面）：

1. 记下原文件的指纹（设备、inode、大小、修改时间、状态变更时间，和现有的 `fileFingerprint` 相同），Python 按原路径解析。先解析、被接受才存字节，顺序和现在一样。
2. 解析被拒绝（失败、计算未正常结束等，规则不变）或者被同名的新导入取代（现有的 `source_import_superseded` 规则），到此为止，什么都不写。
3. worker 把原文件流式读入、算 SHA-256、压缩，先用一个临时名写进暂存库的 `sqlar`。读完再取一次指纹，和第 1 步不同说明文件在导入过程中变了，丢弃并报错。这保证"解析结果"和"存下来的字节"是同一份，`parsed_sha256` 记下这一点。
4. 解析结果交给 renderer，沿用现有 TS 规范化，转成来源行，发回 `stageSourceRows`。存储核心在暂存库的**一个事务**里做三件事：删掉这个 id 之前暂存的行和字节（如果有）；把临时名改成正式名；写入来源行。`byte_size`、`sha256`、`stored_file` 三列用第 3 步算出的值，不采信 renderer 发来的，和现在"大小与校验值总是从实际字节重算"一致。这一步失败或一直没来，临时字节被丢弃，之前暂存的那一版原样保留。renderer 只留摘要。

库里的文件名是 `sources/<来源id>/<原文件名>`。原文件名沿用现有的清理规则（只取基本名，去掉路径分隔符和非法字符）；来源 id 只允许字母、数字、点、下划线、连字符，且不能是 `.` 或 `..`。带着来源 id 这一层，两个同名日志不会互相覆盖，也不需要现在那套改名加后缀的逻辑。

到这里用户文件没有被碰过。下一次保存时这个来源才整体进入文档。

**替换**：导入同名文件沿用现有规则，复用原来源 id。暂存库里出现同 id 的来源，保存时先删旧的再复制新的。保存前读详情时先查暂存库。已用固定快照走通：连续暂存两版只留后一版；中间一次失败的暂存不影响前一版；保存后文档里只有新版的字节和解析行，其他来源逐行未变。

**删除**：renderer 把它从来源列表里拿掉，保存时它的摘要、详情、原始字节一起删除。配合 `auto_vacuum = FULL` 和 `secure_delete = FAST`，被删的字节不留在文件里，文件当场缩小（实测标记字节残留为 0）。默认设置下字节会留在空闲页里。

来源的摘要和详情只有两种写法：**随导入整体写入，随删除整体删除**。导入之后，除了来源在列表里的排序键（保存时按来源列表更新），没有任何接口能改它们。

### 7.5 原始文件物化

Python 和外部查看器都只认路径，所以需要时把字节解出来：

- 物化是存储核心内部的函数，不在端口上。它把字节解压到 `<会话目录>/files/<来源id>/<SHA-256 前 12 位>/<文件名>`，边写边核对长度和 SHA-256，核对通过才改名到位，并设为只读。同一份内容再次请求，先 `stat` 比较物化时记下的大小和修改时间，没变才返回已有路径，变了就重新解压（只读挡不住经"临时文件加改名"保存的编辑器）；拼出路径后还要断言它仍在 `<会话目录>/files/` 之下。来源被替换后哈希变了，自然得到新路径，不会把旧字节交出去。和读详情一样，先查暂存库，再查文档。
- `reparseSource` 物化后交给 Python 重新解析。今天"补载振动位移"就是重新解析整份日志，这条路径保留。
- `openSourceExternally` 物化后交给外部查看器（GaussView、文本编辑器）。

物化出来的是**只读副本**，改它不会回到项目里。要更新一个来源，重新导入同名文件。

这改变了现在的一个行为：现在外部程序改写项目工作区里的副本后，窗口重新获得焦点时会被发现并重新解析。新方案里原始字节在库内不可变，这条"聚焦时对全部来源重新哈希"的链路（`sourceFileRefresh.ts`、`inspect-project-source-files`）随之删除。

导入时 Python 直接解析用户的原文件，不需要物化。

### 7.6 未加载的详情为什么不会被存成空值

靠结构保证，不靠小心：

1. 变更集的类型里**没有**详情表，也没有来源摘要表。renderer 想写也没有字段可写。
2. 存储核心拒绝 8 张图谱表以外的任何表名（实测）。
3. 详情只由导入写入、只随来源删除。
4. renderer 能编辑的一切（图谱、手工结构、校正项）都在概览里一次读全，不存在"部分加载的可编辑对象"。延迟加载的只有三类不可变的东西：来源详情、图片字节、原始日志。

验证：在从未读取任何详情的情况下连续做 9 次图谱保存，全部来源表和 `sqlar` 的内容哈希不变。

### 7.7 撤销与重做

撤销历史留在 renderer 内存里，结构不变。因为保存比的是状态：

- 撤销回已保存状态，差异为空，项目变回未修改。
- 保存之后再撤销，下一次保存把改回去的行写入。
- 图片在标注里只是一个名字，撤销快照不再各带一份 base64。图片字节在会话内一直缓存：删掉图片标注并保存后，文档里的图片已被清掉，这时撤销把标注带回来，下次保存要能把图片重新写入。漏带字节的话外键会让保存失败，不会留下指向空处的标注。
- 从列表里移除的来源，在暂存库和文档里都留到下次保存；会话结束时暂存库整体丢弃。

代码阅读还发现一处需要先确认的现有问题：节点拖动的快照里没有标注字段，恢复时用空数组代替（`appCanvasPointerActions.ts:129-143`、`appStateAppliers.ts:158-167`），看起来撤销一次节点拖动会清空画布标注。作者复读了这三处代码（拖动快照 `appCanvasPointerActions.ts:135-142` 不带标注，`projectWorkspace.ts:107-117` 和 `appStateAppliers.ts:165` 用空数组兜底），读法一致，但**没有运行确认**。如果属实，在自动保存变便宜之后它会被更快写进文件，应当在切换前查清。

### 7.8 跨画布引用

- 来源是项目级的，任何画布上的节点都可以引用同一个来源。Ni-fxc 有 11 个来源被多个画布使用。`nodes.source_id` 是普通列，不是外键。
- 现在"删除文件及节点"只清理当前画布，其他画布上的节点会留下悬空的来源引用。存储层接受这种状态，为悬空引用取详情返回"没有"，不报错。是否改成清理所有画布是领域层的决定，不在本设计内。
- 零点 `baseline_node_id` 是项目级的单个节点 id，只在当前画布里匹配。这是现有语义，原样保留。
- 跨画布粘贴已有项目级查重，不需要存储配合。

### 7.9 浏览器预览怎么接

浏览器里没有路径，也没有 `node:sqlite`，所以由开发服务（`npm run dev`、`npm run preview` 启动的那个本机服务）承载同一个存储核心：

- 打开：把用户选的文件整个上传，服务把它放进自己的会话目录，按 6.3 打开，返回概览。
- 读详情、读图片、导入：同样的端口方法，走回环接口。导入本来就要把文件字节上传给服务做解析，同一次请求里顺便暂存。
- 保存：服务走另存为的管线（6.6），目标是会话目录里的一个新文件，写好后把它发回浏览器下载，会话随后切换到它。发回的是已经关闭的文件，不去读正开着的库。浏览器里新建、还没有文档的项目走同一条路（6.4）。浏览器端仍然是"保存等于下载完整文档"，和现在一样；只写变化这一点在浏览器里体现不出来。
- 浏览器预览没有 `openSourceExternally`；`reparseSource` 由服务在自己的会话目录里物化后解析。
- 限制：只接受回环加同源请求，不接受客户端给的路径（这两条是现有的）；上传的文档文件不超过 512 MiB。这是新口径，现在的 512 MiB 限的是 ZIP 展开后的内容。

单独托管的静态页面没有这个服务，打不开文档。这和现在"静态页面没有解析能力"是同一个边界。

## 8. SQLite 设置

文档连接：

| 设置 | 值 | 原因 |
|---|---|---|
| `journal_mode` | `DELETE` | 提交完没有旁路文件。WAL 的 `-wal`、`-shm` 会一直在，官方文档直说这让它不太适合做应用文件格式；WAL 还要求所有进程同机，不能用于网络文件系统 |
| `synchronous` | `EXTRA` | 官方文档：回滚日志下 `FULL` 能防损坏，但不保证刚提交的事务在断电后还在；要持久用 `EXTRA` |
| `fullfsync` | `ON` | macOS 的普通 `fsync` 不要求磁盘把缓存写到介质，`F_FULLFSYNC` 才要求。其他系统上无效果 |
| `locking_mode` | `NORMAL`（默认） | 只在事务期间持锁，其他程序随时能读。独占模式会让日志文件在事务之间一直留着 |
| 忙等待 | 打开时 `timeout: 2000` | 默认是 0，拿不到锁立刻失败 |
| `foreign_keys` | `ON` | 外键是每个连接各自开启的，不是文件属性 |
| `secure_delete` | `FAST` | 配合 `auto_vacuum`，删除的来源不留字节。这是连接级设置，每个写连接都要设 |
| `auto_vacuum` | `FULL`（建库时定） | 删除后文件自动缩小，不需要另跑 VACUUM |
| `trusted_schema` | `OFF` | 官方对"打开别人给的数据库文件"的建议之一 |
| `cell_size_check` | `ON` | 同上 |
| 防御模式 | 开（`node:sqlite` 24.14 起默认开） | 禁止普通 SQL 改写系统表 |

事务与锁：

- 读：单条语句，或一个很短的读事务。绝不跨 IPC 调用持有读事务。
- 写：只有保存，`BEGIN IMMEDIATE` 一开始就拿写锁，冲突在开头暴露而不是写到一半。
- `COMMIT` 可能因为别的进程正在读而返回忙，此时事务还在，可以重试（实测）。在限定时间内重试，仍不成功就回滚并报"文件正被占用"。
- 会话期间不持有任何锁。别人能不能写取决于 SQLite 文件锁；别人写没写过由 `data_version` 发现。
- 保存时附加的暂存库已设成 `journal_mode = MEMORY`、`synchronous = OFF`，所以提交只在用户目录里产生文档自己的一个日志。暂存库保持默认设置的话，提交期间会多出一个 `<文档>-mj…` 主日志（两种情况都已实测）。
- 不需要 checkpoint，那是 WAL 的概念。

复制与备份：正在使用的文档只通过 `VACUUM INTO` 复制。它不能在事务里执行，目标必须不存在或是空文件，输出保留 `application_id`、`user_version`、`auto_vacuum` 和表定义原文（均实测）。官方文档说明它的输出不是崩溃原子的，所以总是先写临时文件再改名。`node:sqlite` 也提供在线备份接口 `sqlite.backup`，但它不压实、会直接覆盖已有目标，这里用不上。

不可信文件：先看文件头再打开；核对 schema 指纹；防御模式；物化时核对长度，解压结果超过 `sz` 立即中止。上限：单个来源 512 MiB（引擎的解析上限），单张图片 10 MiB（现有），来源数 20,000（沿用现有的条目上限，打开时用一条计数语句检查）。概览也有上限：打开时先用计数和长度求和检查图谱表与来源摘要表，文本总量超过 64 MiB（现在对状态 JSON 的上限）就拒绝打开，避免把别人给的超大文件整块读进内存再发给 renderer。现在的"归档不超过 2 GiB、展开不超过 4 GiB"是针对 ZIP 的，随 ZIP 一起消失。

库里的名字来自文件，打开时逐个核对，不符就拒绝打开：来源 id 只含字母、数字、点、下划线、连字符，且不是 `.` 或 `..`；`stored_file` 必须恰好是 `sources/<id>/<一段文件名>`，这一段文件名非空，不是 `.` 或 `..`，不含 `/`、`\`、NUL、`:`，不以点或空格结尾（Windows 上 `\` 也是分隔符）；图片名必须是 `images/<64 位十六进制>.<扩展名>`。物化时用的文件名取 `stored_file` 的最后一段。不做这一步的话，一个 id 为 `..` 的来源能让物化写到会话目录之外。

暂存库和另存为的临时文件：`journal_mode = MEMORY`、`synchronous = OFF`，它们在发布之前丢了无所谓。

## 9. 目录与临时数据

| 数据 | 位置 | 生命周期 |
|---|---|---|
| 用户文档 | 用户选的位置；对话框默认仍是系统"文档"目录 | 用户管理 |
| 会话根目录 | `<userData>/document-sessions/<随机名>/` | 窗口存活期间，和现在一样：关窗时删，新窗口新建 |
| 会话暂存库 | `<会话根>/<项目会话>/staging.sqlite` | 会话建立时建，带表定义；保存后清掉已提交的行；项目关闭时删 |
| 物化副本 | `<会话根>/<项目会话>/files/…` | 首次需要时建；项目关闭时删 |
| 另存为临时文件 | 目标文件旁边 | 成功后改名，失败即删 |
| 开发服务的会话目录（浏览器预览） | 系统临时目录下 | 服务退出时删；标签页关掉后不再有请求的会话，空闲 30 分钟后删 |

- 会话数据放在 `userData`，不放系统临时目录。长时间开着的项目会被系统的临时目录清理误删，这正是提交 `6656ecb` 把工作区挪出去的原因。暂存库里有还没保存的原始日志，更不能丢。Electron 文档提醒 `userData` 不适合放大文件，因为有的环境会把它备份到云端。本设计沿用现有位置，放进去的数据比现在少得多；Windows 上要不要换到本机不漫游的目录，留到 Windows 验证时定。
- 相比现在，会话目录不再有整份解压的日志（Ni-fxc 是 398 MB），只有没保存的新来源和用到过的副本。
- **陈旧目录清理**是现在缺的。每个会话根目录旁边有一个只用来占锁的空库 `<随机名>.lock`：进程先建它并开一个不提交的写事务，然后才建目录。启动清理时只看已有的目录，对它的锁文件尝试拿同一把锁，拿到说明原进程已经不在，删掉目录和锁文件；拿不到就不动。顺序是"先持锁再建目录"，所以另一个刚启动的实例不会被误删。进程无论怎么退出，操作系统都会释放文件锁，所以不依赖进程号，也不依赖退出时的清理代码跑没跑完。第二个进程拿不到已被持有的写锁这一点已实测。三个实现要点，来自评审的探针：锁属于连接对象而不是进程，所以占锁的连接在主线程里打开，放在模块级变量里一直留到关窗，不能放在会结束的 worker 里，也不能被垃圾回收；锁文件和文档一样，除了 `stat` 不许用 `fs` 碰；清理别人的目录时试锁要用 0 超时，否则每个活着的实例都要白等 2 秒。
- 关闭窗口：等进行中的保存和导入结束，关闭全部会话的连接，删除根目录和锁文件。关闭单个项目同理，只删它自己的子目录。
- 连接关掉就算关闭成功，目录删除尽力而为，删不掉的留给下次启动的陈旧清理。现在的做法是删不掉就把会话恢复回来重试；新方案的会话目录里没有图谱状态，不值得为它留住会话。
- 外部查看器开着某个副本时项目被关闭：macOS 上副本会被删；Windows 上多半删不掉（未验证），留给下次启动清理。这一点要在用户文档里写明。

## 10. 平台与文件系统边界

| 环境 | 状态 |
|---|---|
| macOS 本机盘（APFS） | 本文所有"实测"都在这里：Apple M1 Pro，macOS 27.2。是语义核对和小规模计时，不是整机验收 |
| Windows 本机盘（NTFS） | **未验证**。已知的差别，来自 SQLite 源码和微软文档：SQLite 打开文件时不允许别的程序删除或改名，所以文档在 RxnCanvas 里开着时，资源管理器里不能改名、移动、删除它，同步程序也替换不了它。这和 Office 文档的表现一样，但和现在不同。Node 的 `rename` 是一次不重试的 `MoveFileExW`，目标被占用就失败；微软对"整文件替换"推荐的是 `ReplaceFile`。另存为要为此准备有限次重试和明确的报错。待查：杀毒和索引对日志文件的干扰；`fullfsync` 无效时的落盘耗时；6.6 第 5 步的 fsync 在 Windows 上要用可写句柄 |
| 同步盘（iCloud Drive、OneDrive、Dropbox 等） | **未验证，暂不支持在其中直接编辑**。见下 |
| 网络盘（SMB、NFS） | **未验证，暂不支持**。SQLite 官方：网络文件系统的锁实现常有缺陷，最好的办法是不要把库放在上面；远程使用风险自负 |
| 只读位置 | macOS 实测：能打开，写入被拒，从只读文件和只读目录另存到别处成功。例外：只读文件旁边留着崩溃的日志时打不开也另存不了，要先让它可写一次 |
| 本机备份软件（Time Machine、文件历史记录） | 恰好在保存期间拷走的副本，要连同 `-journal` 一起恢复才是好的（SQLite 文档把后台备份列为损坏原因）。选丙没有这个问题。未验证 |
| 断电 | 未模拟。设置按官方文档的持久性建议选取 |

同步盘的具体风险，按可能性从高到低：

1. 同步程序在保存期间读走文件，上传了一份半写的内容。本机文件没事；随后文件再次变化会重新上传。有风险的是另一台设备恰好拿到并打开了中间版本。这个窗口对小改动约 15 ms，一次增删很多来源时更久。
2. 崩溃后留下的日志文件和主文件被分开同步，或者一个已经删除的旧日志被同步程序放回来。SQLite 靠文件名找日志，放回来的旧日志会被当成需要回滚，这会损坏文件。这是 SQLite 文档明确列出的损坏原因。
3. 同步程序用下载的版本替换本机文件。macOS 上这会让本会话的写入被拒绝，不会写坏；Windows 上文件开着时替换不了。

本设计**不**做同步盘检测，也不做自动降级。结论要等验证之后写进用户文档。在那之前对用户的说法是：项目放在本机盘上编辑，同步盘只用来放不在编辑的副本。

这个说法有先例。把 SQLite 库当用户文件用的几个产品，官方文档都要求把库放在同步目录和网络目录之外：Lightroom Classic 的目录文件、Anki 的 collection、Zotero 的数据目录、calibre 的书库。各家同步程序的官方说明里，微软写明 OneDrive 不同步正被程序打开的文件，Dropbox 写的是"可能无法正常同步"，Google 没有说明；没有哪一家写明会跳过 SQLite 的日志文件。

验证时还要确认两件事。macOS 开了"桌面与文稿"同步、或 Windows 开了 OneDrive 文件夹备份时，系统的"文档"目录本身就在同步盘里，默认保存位置会落进去。这两个系统还都可能把久未使用的文件变成"仅在云端"，打开时要先下载，可能很慢或失败。

选丙（整文件重写后替换）则前两条不存在：没有原地事务就没有日志文件，文件每次都是整体替换。第 3 条和"别的程序改了文件"的处理与乙相同，因为两种做法都按需从用户文件读详情，会话里都没有今天那份完整的解压副本。这是 6.1 那个选择的实质。

## 11. 与架构约束的对照

| AGENTS.md 的约束 | 本设计 |
|---|---|
| 领域核心不依赖 UI 框架、桌面运行时 | 对象与行互转、差异、排序键是纯 TS，不引入 Electron、React、SQLite |
| 端侧能力通过薄壳适配共享核心 | 一个存储核心，两个传输（IPC、回环 HTTP）；壳里没有领域规则 |
| 共享数据结构有稳定命名和清晰字段，不用松散字典 | 表定义是唯一来源；端口和变更集有明确类型；一个字段一列 |
| 数值显式记录单位、能量基准、校正来源 | 5.5 |
| 解析器和能量计算可无 UI 单测 | 不变。新增的映射、差异、存储核心同样可以无 UI 测试 |
| 文件格式读写用结构化方式，不拼字符串 | SQL 参数绑定；表名、列名以库内定义为白名单 |
| 不把量化任务调度当作范围 | 不涉及 |
| 未发布，不需要旧格式兼容 | 不读 ZIP，不做迁移分支，格式变更只升版本号 |
| 不未经确认改写既有文档 | 本文是新增文件；架构文档等到切换时再改，见 12.3 |

Python 引擎保持"无状态解析器"的定位：不打开项目库，不写项目数据，只解析路径、做结构感知。

## 12. 实施

用户批准后，按 AGENTS.md 的规则先在 `.codestable/roadmap/` 立项，再逐条推进。下面是建议的拆法。

### 12.1 阶段

| 阶段 | 内容 | 完成标志 |
|---|---|---|
| 0 清障 | 修节点 id 查重；确认并处理撤销清空标注的问题；删掉今天就没人调用的代码（Python `project.open`/`project.save`、`exports` 清单、`.json` 单文件保存分支、schema 1 分支） | 现有测试通过，行为不变 |
| 1 领域行模型 | 表定义文件；对象与行互转；排序键；差异；摘要与详情类型拆分 | 纯 TS 单测；用固定快照做全字段往返 |
| 2 存储核心 | 驱动封装；建库、打开、概览、详情、暂存、保存、另存为、物化、校验、陈旧目录清理；worker 宿主 | 13.1 的存储测试在 `node --test` 下通过；不接 UI |
| 3 切换 | 桌面 IPC 改为端口；renderer 改为概览加按需详情加变更集保存加图片引用；浏览器预览改走开发服务；删除 ZIP 全部读写 | 13.3 的真实项目验收通过；架构文档同步 |
| 4 平台验证 | Windows 本机盘；同步盘与网络盘的结论 | 结论写进用户文档 |

阶段 3 必须一次合入：没有兼容层，桌面和浏览器预览不能一个新格式一个旧格式。阶段 1、2 不改变产品行为，可以先合。

真实项目的验收需要一个把旧 ZIP 转成新格式的**一次性脚本**，放在 `web/scripts/`，由现有原型脚本改写。它是测试夹具工具，不进产品，不在运行时调用；是否也用它转换用户手里的真实项目，见第 14 节。

### 12.2 受影响的模块与契约

| 模块 | 变化 |
|---|---|
| `web/electron/project-documents.cjs` | 重写为会话管理：同一文件只开一个会话、按项目排队、另存为目标占用，这些规则保留 |
| `web/electron/main.cjs` 的项目相关 IPC | 打开返回概览而不是整份 JSON；保存接收变更集；新增读详情、读图片、暂存来源行、重新解析、外部打开；删除 `inspect-project-source-files`；不再向 renderer 暴露工作目录路径 |
| `web/electron/preload.cjs`、`appRuntimeEffects.ts` | 跟随 IPC 变化 |
| `web/src/domain/projectPackages.ts` | 保留领域类型和规范化器；删除 JSON 信封的构建、解析、序列化 |
| `web/src/domain/sourceParseTypes.ts` | 引擎输出类型不变；新增摘要、详情两个持久化侧类型 |
| `useProjectSaving.ts`、`projectDocumentState.ts` | "已修改"按 6.1 的三条判断；保存回执只剩文件路径 |
| 读详情的四处界面：`CanvasWorkspace.tsx`、`InspectorPanels.tsx`、`Molecule2DEditorDialog.tsx`、`appReportExport.ts` | 改为向详情缓存要数据 |
| 走遍全部详情的非界面路径：打开时对账、工作区快照克隆 | 改为只用摘要；来源摘要是不可变对象，直接共享引用 |
| 图片标注：`CanvasAnnotation`、插入与显示 | `dataUrl` 改为图片名加媒体类型，字节按名缓存 |
| 候选登记 | 只发摘要给引擎。引擎本来就只用摘要字段 |
| `web/scripts/browser-engine.cjs` 一类的开发服务中间件 | 新增文档接口：只接收上传的字节，只返回字节，不接受客户端给的路径 |
| `rxncanvas/engine.py`、`engine_ipc.py` | 删除 `project.validate`、`project.open`、`project.save` 及其辅助函数和能力声明 |
| 打包 | 不新增原生依赖。删除 `fflate`、`yauzl` 两个运行时依赖 |

### 12.3 应删除的旧实现

- `web/electron/project-archive.cjs` 及其测试：压缩数据复用、归档指纹、提交后复核。
- `web/electron/project-store.cjs` 的绝大部分：工作区状态文件、ZIP 导入导出、清单、哈希缓存、存储路径命名与去重、`slim*` 系列、旧位置兼容分支。
- `web/src/app/browserProjectDocuments.ts` 及其测试（fflate 版）。
- `web/src/app/sourceFileRefresh.ts` 及其 IPC。
- `buildProjectPackage`、`stringifyProjectPackage`、`parseProjectPackage`、schema 1 与 2 的信封和重载、`importLedger` 的类型与构建函数、`{candidateIndex}` 引用编码。
- 5.7 列出的字段。其中 6 个能量字段除了类型和规范化器，还列在 `energyDisplay.ts:83-98` 的数值键清单和引擎的 `ParsedEnergyTableData`（`engine.py:134-149`、`1284-1303`）里，要一起删。
- Python 的 `project.*` 命令，以及 `smoke.cjs`、`tests/test_engine.py` 里对应的断言。
- `main-project-state.test.cjs`、`main-startup-restore.test.cjs` 要按新 IPC 重写：它们从 `main.cjs` 源码里截取函数体来测，并且断言了将被删除的 IPC。
- `web/scripts/perf-project-storage.cjs` 及其测试（ZIP 基准），换成新格式的基准。
- 未跟踪的三个原型脚本：`sqlite-project-prototype.cjs`、它的测试、`perf-project-sqlite.cjs`。原型把节点和来源存成 JSON 文本、用数组下标作主键、保存时现场压缩，都不是本设计的做法，不能直接转正。

切换时需要同步的文档，现在不动：`AGENTS.md` 的"项目主格式"一句、`ARCHITECTURE.md`、`core-platform.md`、`web-workbench.md`、`desktop-rebuild-verification.md`、`project-storage-performance.md`、`python-parser.md`、`web/electron/README.md`、用户文档里关于保存和外部打开的说明。

## 13. 测试与验收

### 13.1 核心行为测试

只列出错代价高的行为。12.3 会把现有的存储测试连同 ZIP 代码一起删掉，所以下面就是切换后必须存在的存储测试的完整清单，不是举例。

存储核心（`node --test`）：

0. **连接设置**：保存开事务前，文档连接的 `journal_mode` 是 `delete`、`synchronous` 是 3；附加暂存库之后仍然如此。
1. **原始字节**：含 0x00、0xFF、CR、LF 的二进制，大于 1 MiB，零长度，非 ASCII 文件名；存入后物化，SHA-256 一致。
2. **保存要么全有要么全无**：事务中途注入失败（约束不满足、缺来源字节、主动抛错），文档 SHA-256 与保存前相同，旁边没有日志文件，暂存库未变，重试成功。
3. **保存中途进程被杀**：连续保存中用 `SIGKILL` 杀进程多轮；每次重新打开都是某一次完整保存的状态，`quick_check` 通过；留下的日志在下一次保存后消失。
4. **另存为**：带着未保存的编辑和未保存的新来源另存，新文件读回来等于会话状态；原文件逐字节不变；成功后才切换；目标目录不可写时会话留在原处、不留临时文件；目标旁有旧的 `-journal` 或 `-wal` 时，由 SQLite 清掉之后才覆盖，清不掉或只有日志没有目标时拒绝；路径里带单引号也能存。
5. **未加载详情不丢**：不读任何详情，做若干次图谱保存，全部来源表与 `sqlar` 内容哈希不变；变更集里出现非图谱表被拒绝。
6. **来源增删**：暂存的来源在保存前不出现在文档里；保存后恰好提交一次，第二次保存不再写任何来源行；不在列表里的暂存来源永不进入文档；删除后文件里搜不到它的字节，文件变小；同名重新导入是替换。
7. **不保存**：关闭会话后文档 SHA-256 不变，会话目录被删（夹具不是 WAL，也没有热日志）。
8. **外部修改**：另一连接提交后，本会话的保存被拒绝，对方的内容保留，另存为的结果等于本会话的图谱；对方删掉仍被引用的来源时另存为报错并点名；文件被替换、移走、删除后保存被拒绝（包括变更集为空的保存），另存为仍能保住当前编辑；对方清掉了仍被引用的图片时点名报错；另一个实例保存到一半崩溃、文件内容其实没变时，本会话仍能保存。
9. **占用**：另一连接持写锁时，保存报占用而没有部分写入。
10. **不可信文件**：ZIP、乱码、零字节、别的 SQLite 库、版本不符、多出触发器、概览超过上限、来源 id 或库内文件名不合规（含 `..\` 开头的文件名）；文件头被写坏但旁边有完好日志的能恢复打开；全部拒绝，输入文件不变，没有会话目录残留。被改成 WAL 的文档单独一条：能打开，模式改回，表内容不变。
11. **陈旧目录**：进程被杀后目录下次启动被清掉；另一个活着的实例的目录不被清。
12. **同一文件只开一个会话**：重复打开、同时发起两次打开、经符号链接或硬链接打开，得到的都是同一个会话；另一路径下的副本是独立会话。
13. **另存为的目标**：两个项目抢同一个目标，后者被拒；目标是本会话当前文件时等同普通保存；覆盖一个已存在的文件成功，不留临时文件。
14. **顺序**：同一项目的请求按到达顺序执行，前一个失败不影响后一个；有导入未完成时保存被拒。
15. **替换来源**：同名重新导入被拒绝、被取代或暂存失败时，上一版的字节和解析行原样保留；连续替换只留最新一版；保存后文档里只有新版。
16. **损坏的原始字节**：改坏一个 `sqlar` 值后文档仍能打开，后台校验把它列为问题，重新解析和外部打开被拒。
17. **关闭会话**：等待进行中的保存和导入结束；目录删不掉时会话仍算关闭。
18. **上限**：超过大小上限的来源和图片被拒。

领域（Vitest）：对象与行往返，含多候选、摘要与候选共用结构、重复的 `candidate_id`；差异的性质（把差异应用到旧状态得到新状态；撤销回原状差异为空；只改视图不算已修改；只导入来源不建节点算已修改；替换来源算已修改）；排序键只改动必要的行；同画布重复 id 报错；非有限数报错。

工作台（Vitest）：打开后只为当前画布请求原子；结构对话框打开时才请求模式和位移；现有 `useProjectSaving` 的语义测试在新契约下继续通过（保存期间的编辑仍算已修改；关闭时三种选择；保存失败不关闭；导入未完成不保存，完成后可重试；选了"不保存"的项目不再保存；已移除项目的迟到结果被忽略）；**刚打开且没有编辑的项目不是已修改**。

壳（`node --test`）：未命名项目保存只弹一次对话框，取消不留文件；自动保存从不弹对话框，只在开启且有目标时执行；启动恢复按 6.3 处理打不开的文件。

浏览器传输（Vitest 加开发服务中间件）：上传桌面保存的文档能打开；浏览器保存下载的文件桌面能打开，原始字节一致；缺来源字节的保存被拒。

最后一条针对代码阅读发现的疑点：打开时"已保存基线"是在来源对账之前记录的，对账如果改了节点，项目可能一打开就是已修改，开着自动保存时会一打开就写文件。未运行确认。

### 13.2 设计阶段已经做过的核对

在产品所用的 Electron 自带 Node 上、用合成小库或固定快照的结构化内容做的一次性核对，不是基准，也不是产品测试。脚本和结果在 `/tmp/opencode/rxncanvas-sqlite-design-probes-20261125/`，系统可能清理临时目录，脚本可重跑。原项目文件和原始日志没有被读写；固定快照只读。

| 核对内容 | 结果 |
|---|---|
| 5.2 的表定义装入 Ni-fxc 结构化内容再读回 | 全字段一致（空值与缺省视为相同）；严格映射没有遇到未知字段 |
| 6.5 的保存流程 | 7.3 的表；失败后文档逐字节不变；删除文件中部的一个来源后，它的 id 和字节在文件里都搜不到，文件缩小，其他来源未变 |
| 6.6 的另存为和 6.9 的外部修改 | 另存为后原文件逐字节不变、新文件等于会话状态；外部提交后原地保存被拒，另存为保住本会话的图谱；对方换掉同 id 来源时被点名拒绝 |
| 7.4 的来源替换 | 暂存两版只留后一版；失败的暂存不影响前一版；保存后只有新版，其他来源未变 |
| 只读位置 | 只读文件、只读目录：写入被拒，`VACUUM INTO` 到别的目录成功 |
| 回滚与崩溃恢复 | 回滚后文档与保存前逐字节相同；连续保存中 `SIGKILL` 40 轮，每轮重开都是一次完整保存的状态（6.8） |
| 外部修改 | `data_version` 的行为；文件被替换、移走、删除时 `data_version` 不变、第一条写语句被拒（1032）、仍可 `VACUUM INTO` 救出 |
| `sqlar` | 系统 sqlite3 解出的文件与原字节一致 |
| 两种保存方式的耗时 | 6.1 的表。Node 的 `fs.copyFile` 克隆标志在 macOS 上不产生克隆（强制克隆返回 `ENOSYS`，libuv 源码只在 Linux 上做）；APFS 的 `cp -c` 克隆 87 MiB 约 2 到 3 ms，未采用 |
| 合成小项目 | 校正项、解析警告、文字和图片标注、4 个候选（其中两个共用一份结构）、没有解析结果的来源、零长度来源、非 ASCII 文件名：往返一致 |
| 独立评审的探针 | SQLite 对抗评审另跑了一批小探针（旧 `-wal` 留在另存为目标旁、路径里带引号、文件头被写坏、占锁连接被回收等），结论已并入第 6、8、9 节。脚本在 `/tmp/opencode/rxncanvas-sqlite-design-review-adversary/` |
| 真正的 Electron 主进程 | `node:sqlite` 在主进程、worker 线程、`utilityProcess` 里都能建库读写（隔离的临时 `userData`，不开窗口） |

### 13.3 真实项目验收（切换阶段）

在 Ni-fxc 的**副本**上做，全程核对原项目 SHA-256 仍是 `21a7e311…e564`。

1. 用一次性脚本转换副本。逐个物化 154 个来源，SHA-256 与原日志一致；图谱和来源摘要与旧 JSON 状态逐字段一致。
2. 桌面应用打开：来源 154、画布 4、节点 93；当前画布缩略图出齐；打开结构对话框，3D 可旋转可选原子，默认模式能播放和暂停。
3. 移动节点、改名、加边、撤销、重做，保存；重开后一致。
4. 新增固定的那个日志（`Hfix-ts.log`），保存，重开；已有来源的字节哈希不变。删除它，保存；文件里搜不到它的字节。
5. 另存为到另一个目录；原文件 SHA-256 不变；新文件独立可开。
6. 修改后选"不保存"关闭；文件 SHA-256 不变。
7. 保存循环中杀掉进程若干次；每次重开都是某一次完整保存后的状态，`quick_check` 通过。
8. 桌面 1440 × 900 和窄屏 390 × 844 下画布、表格、检查器无重叠（AGENTS.md 的界面验证要求）。
9. 记录：从打开到工作区就绪、点保存到回执、应用内存。用现有 `perf:desktop` 的里程碑口径，和切换前的同一协议对比。**只报告，不设承诺。**
10. 浏览器预览（`npm run dev`，`http://127.0.0.1:5173/`）：打开同一个副本，编辑，保存下载，下载的文件能被桌面打开。

## 14. 需要拍板的事

用户已明确必须通过 OneDrive 同步。下表保存、同步、外部修改和 Windows 占用相关条目已按新要求修订；其他条目仍为建议，未因这次需求澄清而自动获批。

| # | 问题 | 建议 | 选另一边的后果 |
|---|---|---|---|
| 1 | 满足 OneDrive 同步要求的保存方式 | 本地工作数据库，向用户路径发布完整快照；具体设计仍待确认 | 用户文件的发布仍有整文件 I/O，不能采用旧原地事务性能数字作为保存承诺 |
| 2 | OneDrive 与其他存储位置 | OneDrive 为必须支持、待验收的目标；SMB/NFS 不在本次范围 | 不能以“暂不支持同步盘”代替用户要求，也不能把未验收写成已支持 |
| 3 | 别的电脑或程序更新了文件 | 本地副本保持同一版本；检测到目标变化时停止覆盖并保留当前编辑，见专项草案 | 普通文件同步没有跨设备事务锁，不承诺自动合并或彻底排除并发覆盖 |
| 4 | 外部查看器打开的原始文件 | 只读副本；更新来源靠重新导入同名文件；删除"聚焦时重新哈希并重解析" | 保留的话要把副本的改动写回库里，原始字节就不再是不可变的 |
| 5 | 浏览器预览 | 由开发服务承载同一个存储模块 | 内嵌 WASM：多一套实现。不支持文档：丢功能 |
| 6 | 旧 ZIP 项目 | 产品不读。只留一个一次性转换脚本，用于验收，也可用于转换手里的真实项目 | 不留脚本：真实项目无法验收，旧项目只能重做 |
| 7 | 清理没人用的字段和命令（5.7、12.3） | 一并删除 | 保留 6 个能量字段要在三张表各加 6 列 |
| 8 | 打开后的后台全量校验 | 保留。注意它和现在不同：来源字节损坏不再阻止打开，而是列为问题；图谱行没有内容校验（7.2） | 只在用到某个文件时校验：更省，但损坏要到用的时候才发现。阻塞式校验：和现在一样严，但打开要等全部日志解压完 |
| 10 | Windows 的文件占用 | 长期开启的 SQLite 连接只指向本地副本，不长期占用 OneDrive 文件；发布时短暂占用及重试需实机验证 | 原先要求用户接受整个编辑期间不能改名、移动或同步替换的建议撤回；不能承诺完全没有短时占用 |
| 9 | 驱动 | `node:sqlite`，封在一个文件里 | `better-sqlite3`：接口稳定，但多一个原生运行时依赖，打包和签名要单独处理，在 Electron 43 上未验证 |

## 15. 证据与资料

本文的 KB、MB 按 1000 进位，MiB 按 1024 进位。

评审的覆盖范围：三项由独立评审完成并已并入（生命周期契约、数字核对、SQLite 对抗）。另外四项（代码事实、表结构对照领域类型、renderer 可行性、验收项完整性）的独立评审因推理网关故障没有跑完，改由文档作者自己复核，结果见 15.4。作者自查不等于独立评审，这四个角度**仍没有第二方复核**。

### 15.1 已有测量（未重跑）

来源：`/Users/linsay/Documents/chemistry/RxnCanvas-sqlite-benchmark-20261124/results-fixed-source.json`，汇总 `/tmp/opencode/rxncanvas-sqlite-report-20261124.json`，说明见 `.codestable/compound/2026-11-24-explore-single-project-sqlite.md`。三次独立进程的中位数，未清系统文件缓存，机器当时负载较高。

| 存储操作 | 154 来源：ZIP → SQLite 原型 | 308 来源：ZIP → SQLite 原型 |
|---|---|---|
| 完整打开 | 3177 → 1017 ms | 6503 → 3021 ms |
| 移动一个节点后保存 | 630 → 36 ms | 1139 → 24 ms |
| 新增一个已解析日志 | 924 → 142 ms | 1077 → 118 ms |
| 首次保存 | 15.8 → 13.9 s | 38.2 → 26.1 s |
| 文件大小 | 89.85 → 91.07 MiB | 179.67 → 181.63 MiB |

读这些数字时要知道：

- 两边的"完整打开"不是同一件事：ZIP 解压并校验 CRC、把全部日志写盘；SQLite 校验 CRC 和 SHA-256 但不写盘。
- "移动保存"的 ZIP 一侧走的是产品的整份快照流程，SQLite 一侧拿到的是已知的一处修改；两边都不含 renderer 序列化、IPC、绘制。
- "新增来源"不含化学解析。代码阅读认为 ZIP 一侧把新日志复制并压缩了两次，这一点未执行确认。
- 原型的 schema 和本设计不同（JSON 文本列、下标主键、保存时压缩），这些数字说明的是方向，不是本设计的性能。
- 进程内存高水位 358 → 168 MiB、544 → 175 MiB，是独立存储进程的，不是应用内存。
- 308 个来源那一列不是另一个项目，是把 154 个来源复制一遍的合成夹具，画布和节点数不变。每格是 3 个样本的中位数，同一格内样本最多差到约 1.7 倍。

### 15.2 本文新增的核对

见 13.2。运行环境：Electron 43.8.12（Node 24.22.1、SQLite 3.53.4），darwin arm64。

### 15.3 官方资料

每条都是取到页面原文后引用的。

SQLite（sqlite.org）：

- [原子提交](https://sqlite.org/atomiccommit.html)：回滚日志被删除的那一刻是提交点；热日志在下次打开时回滚；崩溃后日志必须以原名留在数据库旁边。
- [如何损坏数据库](https://sqlite.org/howtocorrupt.html)：复制数据库而不带日志、用另一个文件覆盖而不删旧日志；后台备份或同步在事务中途复制；同进程 `close()` 取消该文件上全部 POSIX 锁；打开期间改名或删除；网络文件系统的锁。
- [WAL](https://sqlite.org/wal.html)：`-wal`、`-shm` 让它不太适合做应用文件格式；所有进程必须同机；WAL 模式持久写在文件里。
- [PRAGMA](https://sqlite.org/pragma.html)：`journal_mode`、`synchronous`（`FULL` 与 `EXTRA` 的区别）、`fullfsync`、`locking_mode`、`data_version`、`application_id`、`user_version`、`auto_vacuum`、`secure_delete`、`quick_check`。
- [事务](https://sqlite.org/lang_transaction.html)：`BEGIN IMMEDIATE`；`COMMIT` 返回忙时事务仍在。
- [文件锁](https://sqlite.org/lockingv3.html)、[网络上使用 SQLite](https://sqlite.org/useovernet.html)。
- [VACUUM](https://sqlite.org/lang_vacuum.html)：`VACUUM INTO` 的目标必须不存在或为空；输出是一致快照但不是崩溃原子的。
- [SQLite 作为应用文件格式](https://sqlite.org/appfileformat.html)、[安全建议](https://sqlite.org/security.html)。
- [SQLite 归档 sqlar](https://sqlite.org/sqlar.html)：表结构与压缩约定。
- [限制](https://sqlite.org/limits.html)：单个值默认上限 10 亿字节。
- [内置与外置 BLOB](https://sqlite.org/intern-v-extern-blob.html)、[比文件系统快 35%](https://sqlite.org/fasterthanfs.html)：后者只适用于约 10 KB 的小块，文章自己说大块时文件系统一般更快。
- [STRICT 表](https://sqlite.org/stricttables.html)、[WITHOUT ROWID](https://sqlite.org/withoutrowid.html)、[外键](https://sqlite.org/foreignkeys.html)。
- [长期支持](https://sqlite.org/lts.html)：承诺文件格式向后兼容。
- [临时文件](https://sqlite.org/tempfiles.html)：哪些文件会出现在数据库旁边。
- [结果码](https://sqlite.org/rescode.html)：`SQLITE_READONLY_DBMOVED`，数据库文件在打开之后被移动，拒绝写入。

Node.js（nodejs.org）：

- [node:sqlite，v24 文档](https://nodejs.org/docs/latest-v24.x/api/sqlite.html)：Stability 1.2 候选发布（自 v24.15.0）；全部接口同步执行；`readOnly` 打开不存在的库会失败；外键默认开启；`timeout` 默认 0；防御模式自 v24.14.0 默认开启；`sqlite.backup` 会覆盖已存在的目标。
- [node:sqlite，最新文档](https://nodejs.org/api/sqlite.html)：`DatabaseSync` 是 `Database` 的弃用别名（DEP0210），`StatementSync` 同理（DEP0211）。

- [稳定性等级说明](https://nodejs.org/docs/latest-v24.x/api/documentation.html)：1.2 的含义是"有望稳定，预计不再有破坏性变更，但仍可能发生"。
- [Node PR #67654](https://github.com/nodejs/node/pull/67654)：把 `node:sqlite` 标为稳定，2026-11-22 合入主干，尚未随任何版本发布。
- [fs，v24 文档](https://nodejs.org/docs/latest-v24.x/api/fs.html)：`COPYFILE_FICLONE` 在不支持时退回普通复制；`copyFile` 不保证原子性；`rename` 会覆盖已存在的目标。
- [libuv 源码，Node v24.22.1](https://github.com/nodejs/node/blob/v24.22.1/deps/uv/src/unix/fs.c)：克隆只在定义了 `FICLONE` 的平台（Linux）上做；macOS 的 `fsync` 走 `F_FULLFSYNC`。

Electron（electronjs.org）：

- [性能指南](https://www.electronjs.org/docs/latest/tutorial/performance)：不要用长操作阻塞主进程；CPU 密集的长任务用 worker 线程，专门的进程是最后手段。
- [进程模型](https://www.electronjs.org/docs/latest/tutorial/process-model)、[utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process)：utility 进程有完整的 Node 接口，适合 CPU 密集或易崩溃的部件。
- [app.getPath](https://www.electronjs.org/docs/latest/api/app)：`userData` 不建议放大文件，有的环境会把它备份到云端。
- [原生模块](https://www.electronjs.org/docs/latest/tutorial/using-native-node-modules)、[ASAR](https://www.electronjs.org/docs/latest/tutorial/asar-archives)：原生模块的重编译与放在归档之外的要求。
- [发布清单](https://releases.electronjs.org/releases.json)：43.8.12 自带 Node 24.22.1、Chromium 150.0.7871.250。
- [Electron PR #47706](https://github.com/electron/electron/pull/47706)：修复 `require('node:sqlite')` 不可用的回归。
- [better-sqlite3 v13.0.0 发布说明](https://github.com/WiseLibs/better-sqlite3/releases/tag/v13.0.0)：改用 N-API，预编译二进制"理论上"可跨 Node 和 Electron 版本使用。

浏览器（用于判断"浏览器内嵌 SQLite"这个备选）：

- [SQLite WASM 用法手册](https://sqlite.org/wasm/doc/trunk/cookbook.md)：载入已有库是把整个文件复制进 WASM 内存后 `sqlite3_deserialize`；导出用 `sqlite3_js_db_export`。
- [SQLite WASM C 风格接口](https://sqlite.org/wasm/doc/trunk/api-c-style.md)：导出受单次分配上限约束，并且要再复制整个库。
- [sqlite3_deserialize](https://www.sqlite.org/c3ref/deserialize.html)：WAL 模式的文件不能这样载入。这也是文档必须保持回滚日志模式的一个理由。
- [MDN：CompressionStream](https://developer.mozilla.org/en-US/docs/Web/API/CompressionStream/CompressionStream)：`deflate` 就是 zlib 格式，与 `sqlar` 的约定一致。

Apple、Microsoft：

- [fsync(2)](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/fsync.2.html)：`F_FULLFSYNC` 才要求磁盘把缓冲数据写到永久存储。
- [CreateFileW](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew)：别的句柄没有允许删除共享时，改名和删除会被拒绝。
- [TxF 的替代方案](https://learn.microsoft.com/en-us/windows/win32/fileio/deprecation-of-txf)：文档类文件的做法是写到新文件再替换原文件，可以用 `ReplaceFile`。
- [TN3150](https://developer.apple.com/documentation/technotes/tn3150-getting-ready-for-data-less-files)：文件可能被系统变成只剩元数据，访问时才下载。
- [iCloud 云盘的"桌面与文稿"](https://support.apple.com/en-us/109344)：开启后"文稿"文件夹存放在 iCloud 云盘里。

同步程序和同类产品：

- [OneDrive：此文件无法同步](https://support.microsoft.com/en-us/onedrive/troubleshoot-onedrive-error-this-file-can-t-be-synced)：程序正在使用的文件在打开期间无法同步。
- [Dropbox：文件未同步](https://help.dropbox.com/sync/files-not-syncing)：在别的程序里开着的文件可能无法正常同步。
- [Lightroom Classic 目录常见问题](https://helpx.adobe.com/lightroom-classic/desktop/technical-support/workflow-issues/catalog-issues/catalog-faq-lightroom.html)、[Anki 手册：文件](https://docs.ankiweb.net/manual/files)、[Zotero：数据目录放在云存储里](https://www.zotero.org/support/kb/data_directory_in_cloud_storage_folder)、[calibre 常见问题](https://manual.calibre-ebook.com/faq.html)：都要求把 SQLite 库放在同步目录和网络目录之外。

### 15.4 作者自查记录（2026-11-25，非独立评审）

只读代码和已有证据，没有运行产品，没有重跑基准。

**代码事实。** 逐条重开了文中带行号的引用：`project-documents.cjs:62-92`、`main.cjs:1702-1724`、`1252-1284`、`1665-1698`、`appRuntimeEffects.ts:251-320`、`project-store.cjs:926-962`、`importLayout.ts:4-16`、`importNodes.ts:19`、`canvasClipboardState.ts:87-90`、撤销相关三处，内容与文中描述一致。文中提到的文件都存在。发现并改正一处遗漏：6 个无生产者的能量字段在 `energyDisplay.ts` 和引擎里还有清单，已补进 12.3。"打开时基线先于对账记录"复核属实（`App.tsx:2419` 的 `markOpened` 在 `2431` 的 `applyProjectTransition` 之前），会不会因此一打开就变成已修改仍未运行确认。没有复核的：`engine.py` 内的行号取自子代理的读码结果，作者只抽查了 `1195-1350`；重复节点 id 是否真能在界面上触发，未运行。

**表结构对照领域类型。** 对着 `projectPackages.ts` 的规范化器逐字段核对了 8 张图谱表：`FlowNode`、`FlowEdge`、`FlowBarrier`、`CanvasAnnotation`、`EnergyCorrection`、画布和项目设置的每个持久化字段都有列，或列在 5.7；`NOT NULL` 和 `CHECK` 没有比规范化器更严的，除了 5.1 第 3 条已写明的整数列。空字符串的文字标注、只有一个维度的尺寸、系数为 0、缩放不大于 0 这些边界，规范化器的输出都满足约束。来源一侧，规范化器只校验 `label` 和 `sourceKind`，其余字段原样透传，所以来源表的约束确实只能按 5.1 第 3 条在导入时把关。三点补充：`parserId` 的"空值"和"缺省"在表里都是 NULL，区分丢失，无功能影响；`CoordinatePreview` 上契约之外的未知键不会被保存；规范化器只要求位移的 `atomIndex` 在范围内、个数等于原子数，没有排除重复，重复时主键会让导入失败，按 5.1 第 3 条处理。未验证：引擎对每种格式的实际输出是否都满足来源表的约束，只在 Ni-fxc（全部是 Gaussian）和一个合成项目上走过。

**renderer 可行性。** 全仓搜索了 `coordinatePreview`、`vibrationModes`、`.atoms`、`dataUrl` 的非测试读取方：读详情的界面就是 7.2 表里的四处；另有 `projectWorkspace.ts:385-396` 的快照克隆（12.2 已列）和 `fileDisplay.ts:295` 的"有没有结构"判断（摘要里的 `summary_structure` 是否为空可以回答）。图片 `dataUrl` 只有 `App.tsx` 和 `CanvasWorkspace.tsx` 读。缩略图和导出两条路径本来就是异步的（`Molecule2DDepiction` 的 effect、`appReportExport.ts` 的 `async` 函数），改成先取详情不需要改调用形态。候选登记返回的 `coordinatePreview` renderer 不读；引擎读入时只要求有 `atomCount`，所以只发摘要可行。导入后会改写解析结果的路径只有三条：同名重新导入（走暂存替换）、聚焦刷新（删除）、补载振动（改为只给界面用），与 7.4"导入后不可变"一致。要注意一点：节点卡片的 memo 比较用的是结构对象的引用，详情缓存必须对同一来源返回同一个对象，否则每次渲染都会重算缩略图。未验证：这些改动的工作量和接入后的实际表现，没有写任何产品代码。

**验收项完整性。** 对照任务的各条要求逐条找了对应章节：状态与新文件（文首）；文件组织、驱动、薄壳边界、日志和图片的放法（第 4 节、5.6、7.1、7.9）；表、主键、关系、单位（5.2 到 5.5）；读写接口、未加载详情、稳定 id、撤销、跨画布（第 7 节、5.4）；打开到崩溃恢复、多实例、外部修改、原地编辑与保存语义的关系（第 6 节）；日志模式、锁、备份、另存为、同步策略、目录与临时数据、平台边界（第 8 到 10 节）；架构约束、阶段、受影响模块、应删除项、测试与真实项目验收（第 11 到 13 节）；官方资料（15.3）。没有发现缺项。没有声称数据库能加速化学布局或 3D 绘制，没有承诺界面提速，没有旧格式兼容层。补了一项此前由文档替用户默认决定的行为变化：Windows 上打开的文档不能在资源管理器里改名，已加进第 14 节。任务要求的是"当前画布概览"，本设计的概览读的是全部画布的图谱加全部来源摘要，理由和实测大小在 7.2；这是有意的偏离，请拍板时留意。
