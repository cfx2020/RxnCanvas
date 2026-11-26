import type { RxnCanvasProjectPackage, SourceFile } from "../src/domain/projectPackages"

export type Cell = string | number | null
export type Row = Record<string, Cell>
export type GraphTable = "project" | "canvases" | "nodes" | "node_corrections" | "node_structures" | "edges" | "barriers" | "annotations"
export type SourceTable = "sources" | "source_parses" | "structures" | "candidates" | "parse_warnings" | "structure_atoms" | "vibration_modes" | "vibration_displacements"
export type GraphRows = Record<GraphTable, Row[]>
export type SourceRows = Record<SourceTable, Row[]>
export type OverviewRows = Omit<GraphRows, "project"> & { project: Row } & Omit<SourceRows, "structure_atoms" | "vibration_modes" | "vibration_displacements">
export type DetailPart = "atoms" | "modes" | "displacements"
export type DetailRows = Partial<Record<DetailPart, [string, Cell[][]][]>>
export type TableChanges = Partial<Record<GraphTable, { upsert: Row[]; delete: Cell[][] }>>
export type DocumentChanges = {
  tables: TableChanges
  sources: { id: string; position: number; sha256: string }[]
  images: { name: string; bytes: Uint8Array }[]
}
export const GRAPH_TABLES: GraphTable[]
export const SOURCE_TABLES: SourceTable[]
export const DETAIL_TABLES: SourceTable[]
export const keyColumns: Record<GraphTable, string[]>
export function sourceEntryName(id: string, name: string): string
export function assignPositions(previous: Map<string, number>, ids: string[]): Map<string, number>
export function graphRows(project: Pick<RxnCanvasProjectPackage, "project" | "canvases" | "energySettings" | "activeCanvasId">, previous?: GraphRows): GraphRows
export function sourceRows(file: SourceFile, position?: number): { rows: SourceRows; storedFile: string }
export function diffRows(baseline: GraphRows | undefined, current: GraphRows): TableChanges
export function decodeOverview(rows: OverviewRows, projectId: string, details?: DetailRows): RxnCanvasProjectPackage
