import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Table } from "@/components/ui/table"
import { PositionedMenu, PositionedMenuItem } from "@/components/ui/dropdown-menu"
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { FileCode2, FileImage, Table2, X } from "lucide-react"
import type { FlowEdge, FlowNode } from "../domain/projectPackages"
import {
  reportExportCapability,
  type ReportExportFormat,
} from "../domain/reportExports"
import {
  energyTableCellText,
  energyTableColumnSpecs,
  sortedEnergyTableRows,
  visibleEnergyTableRows,
  type EnergyDisplayOptions,
  type EnergyTableColumnSpec,
  type EnergyTableMode,
  type EnergyTableRow,
} from "./energyDisplay"

export function ExportDock({
  busy,
  status,
  onExportFormat,
  onClose,
}: {
  busy: boolean
  status: string
  onExportFormat: (format: ReportExportFormat) => void | Promise<void>
  onClose: () => void
}) {
  const formats: ReportExportFormat[] = ["png", "xlsx", "cdxml"]
  const failed = status.startsWith("Export failed:")
  const formatMeta: Record<ReportExportFormat, { description: string; icon: ReactNode }> = {
    png: { description: "Energy diagram image", icon: <FileImage size={16} /> },
    xlsx: { description: "Energy table workbook", icon: <Table2 size={16} /> },
    cdxml: { description: "ChemDraw diagram", icon: <FileCode2 size={16} /> },
  }

  return (
    <PositionedMenu label="Export formats" x={window.innerWidth - 12} y={(document.querySelector('.window-toolbar')?.getBoundingClientRect().bottom ?? 40) + 6} align="end" onClose={onClose}>
      <section aria-label="Export panel">
        {formats.map((format) => (
          <PositionedMenuItem
            key={format}
            aria-label={reportExportCapability(format).label}
            disabled={busy}
            onSelect={() => onExportFormat(format)}
          >
            {formatMeta[format].icon}<span title={formatMeta[format].description}>{reportExportCapability(format).label}</span>
          </PositionedMenuItem>
        ))}
      {status ? (
        <p className={`export-menu-status${failed ? " is-error" : ""}`} role={failed ? "alert" : "status"}>
          {status}
        </p>
      ) : null}
      </section>
    </PositionedMenu>
  )
}

export const EnergyTableView = memo(function EnergyTableView({
  rows,
  nodes = [],
  edges = [],
  selectedNodeId,
  outputUnit: _outputUnit,
  onSelectNode,
  onClose,
}: {
  rows: EnergyTableRow[]
  nodes?: FlowNode[]
  edges?: FlowEdge[]
  selectedNodeId?: string | null
  outputUnit: EnergyDisplayOptions["outputUnit"]
  onSelectNode: (nodeId: string) => void
  onClose?: () => void
}) {
  const [tableMode, setTableMode] = useState<EnergyTableMode>("relative")
  const tableWrapRef = useRef<HTMLDivElement | null>(null)
  const orderedRows = useMemo(
    () => sortedEnergyTableRows(rows, nodes, edges),
    [edges, nodes, rows],
  )
  const visibleRows = useMemo(
    () => visibleEnergyTableRows(orderedRows, tableMode),
    [orderedRows, tableMode],
  )

  useEffect(() => {
    if (typeof tableWrapRef.current?.scrollTo === "function") {
      tableWrapRef.current.scrollTo({ top: 0, left: 0 })
    }
  }, [tableMode])

  return (
    <section className="workbench-energy-table-panel" aria-label="Energy table">
      <header className="workbench-energy-table-header">
        <h2>Energy Table</h2>
        <div className="workbench-energy-table-header-actions">
          <SegmentedControl label="Energy table mode" value={tableMode} onChange={setTableMode}
            options={[{ value: "relative", label: "Relative" }, { value: "absolute", label: "Absolute" }]} />
          <span>{visibleRows.length} rows</span>
          {onClose ? (
            <Button variant="ghost" size="icon-sm"
              className="workbench-energy-table-close"
              aria-label="Close table view"
              title="Close table"
              onClick={onClose}
            >
              <X size={16} />
            </Button>
          ) : null}
        </div>
      </header>
      {orderedRows.length === 0 ? (
        <EmptyState icon={Table2} title="No nodes" />
      ) : (
        <Table containerRef={tableWrapRef} aria-label="Node energies">
          <thead>
            <tr>
              {energyTableColumnSpecs.map((column) => (
                <th key={column.id} scope="col">{renderEnergyTableHeader(column, tableMode)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => (
              <tr key={row.nodeId} data-selected={row.nodeId === selectedNodeId || undefined}>
                <th scope="row">
                  <Button variant="ghost" size="inline" aria-current={row.nodeId === selectedNodeId || undefined} onClick={() => onSelectNode(row.nodeId)}>{row.label}</Button>
                </th>
                {energyTableColumnSpecs.slice(1).map((column) => (
                  <td key={column.id}>{energyTableCellText(row, column, tableMode)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </section>
  )
})

function renderEnergyTableHeader(column: EnergyTableColumnSpec, mode: EnergyTableMode): ReactNode {
  const prefix = mode === "relative" ? "Δ" : ""
  switch (column.id) {
    case "structure":
      return "Structure"
    case "chargeMultiplicity":
      return "Charge / Mult."
    case "egasHartree":
      return <span>{prefix}E<sub>gas</sub>(Eh)</span>
    case "egasKcal":
      return <span>{prefix}E<sub>gas</sub>(kcal/mol)</span>
    case "gasBasisFunctions":
      return <span>Basis<sub>gas</sub></span>
    case "ggasHartree":
      return <span>{prefix}G<sub>gas</sub>(Eh)</span>
    case "ggasKcal":
      return <span>{prefix}G<sub>gas</sub>(kcal/mol)</span>
    case "ggas1mHartree":
      return <span>{prefix}G<sub>gas</sub>+1M(Eh)</span>
    case "ggas1mKcal":
      return <span>{prefix}G<sub>gas</sub>+1M(kcal/mol)</span>
    case "esolHartree":
      return <span>{prefix}E<sub>sol</sub>(Eh)</span>
    case "esolKcal":
      return <span>{prefix}E<sub>sol</sub>(kcal/mol)</span>
    case "solBasisFunctions":
      return <span>Basis<sub>sol</sub></span>
    case "gsolKcal":
      return <span>{prefix}G<sub>sol</sub>(kcal/mol)</span>
  }
}
