import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { CanvasViewControls } from "./CanvasViewControls"
import type { WorkbenchViewMode } from "./projectWorkspace"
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
  onSetViewMode,
}: {
  rows: EnergyTableRow[]
  nodes?: FlowNode[]
  edges?: FlowEdge[]
  selectedNodeId?: string | null
  outputUnit: EnergyDisplayOptions["outputUnit"]
  onSelectNode: (nodeId: string) => void
  onClose?: () => void
  onSetViewMode?: (mode: WorkbenchViewMode) => void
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
        <div className="workbench-energy-table-header-main">
          {onSetViewMode ? <CanvasViewControls mode="table" onChange={onSetViewMode} /> : null}
          {onSetViewMode ? <span className="workbench-energy-table-divider" aria-hidden="true" /> : null}
          <div className="workbench-energy-table-title-group">
            <h2>Energy Table</h2>
            <span className="workbench-energy-table-count">{visibleRows.length} rows</span>
          </div>
        </div>
        <div className="workbench-energy-table-header-actions">
          <SegmentedControl
            label="Energy table mode"
            value={tableMode}
            onChange={setTableMode}
            options={[{ value: "relative", label: "Relative" }, { value: "absolute", label: "Absolute" }]}
          />
          {onClose ? (
            <Button
              variant="ghost"
              size="icon-sm"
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
        <Table containerRef={tableWrapRef} className="workbench-energy-table" aria-label="Node energies">
          <thead>
            <tr>
              {energyTableColumnSpecs.map((column) => {
                const meta = energyTableColumnMeta(column.id)
                return (
                  <th
                    key={column.id}
                    scope="col"
                    data-col-kind={meta.kind}
                    data-group-start={meta.groupStart || undefined}
                  >
                    {renderEnergyTableHeader(column, tableMode)}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => {
              const selected = row.nodeId === selectedNodeId
              return (
                <tr key={row.nodeId} data-selected={selected || undefined}>
                  <th scope="row" data-col-kind="structure">
                    <Button
                      variant="ghost"
                      size="inline"
                      className="workbench-energy-table-row-button flex min-h-9 w-full justify-start rounded-none px-3 py-1.5 text-left font-medium text-(--rxn-ink-strong) enabled:hover:bg-transparent enabled:hover:text-accent-foreground aria-[current=true]:font-semibold aria-[current=true]:text-accent-foreground max-[640px]:min-h-[34px] max-[640px]:px-2.5"
                      title={row.label}
                      aria-current={selected || undefined}
                      onClick={() => onSelectNode(row.nodeId)}
                    >
                      <span className="truncate">{row.label}</span>
                    </Button>
                  </th>
                  {energyTableColumnSpecs.slice(1).map((column) => {
                    const meta = energyTableColumnMeta(column.id)
                    const text = energyTableCellText(row, column, tableMode)
                    return (
                      <td
                        key={column.id}
                        data-col-kind={meta.kind}
                        data-group-start={meta.groupStart || undefined}
                        data-empty={text === "-" || undefined}
                      >
                        {text}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </Table>
      )}
    </section>
  )
})

type EnergyTableColumnKind = "structure" | "meta" | "hartree" | "kcal" | "basis" | "primary-kcal"

function energyTableColumnMeta(id: EnergyTableColumnSpec["id"]): { kind: EnergyTableColumnKind; groupStart?: boolean } {
  switch (id) {
    case "structure":
      return { kind: "structure" }
    case "chargeMultiplicity":
      return { kind: "meta" }
    case "egasHartree":
      return { kind: "hartree", groupStart: true }
    case "egasKcal":
      return { kind: "kcal" }
    case "gasBasisFunctions":
      return { kind: "basis" }
    case "ggasHartree":
      return { kind: "hartree", groupStart: true }
    case "ggasKcal":
      return { kind: "kcal" }
    case "ggas1mHartree":
      return { kind: "hartree", groupStart: true }
    case "ggas1mKcal":
      return { kind: "kcal" }
    case "esolHartree":
      return { kind: "hartree", groupStart: true }
    case "esolKcal":
      return { kind: "kcal" }
    case "solBasisFunctions":
      return { kind: "basis" }
    case "gsolKcal":
      return { kind: "primary-kcal", groupStart: true }
  }
}

function EnergyColumnHeading({ symbol, unit }: { symbol: ReactNode; unit?: string }) {
  return (
    <span className="energy-col-head">
      <span className="energy-col-symbol">{symbol}</span>
      {unit ? <span className="energy-col-unit">{unit}</span> : null}
    </span>
  )
}

function renderEnergyTableHeader(column: EnergyTableColumnSpec, mode: EnergyTableMode): ReactNode {
  const prefix = mode === "relative" ? "Δ" : ""
  switch (column.id) {
    case "structure":
      return <EnergyColumnHeading symbol="Structure" />
    case "chargeMultiplicity":
      return <EnergyColumnHeading symbol="Charge / Mult." />
    case "egasHartree":
      return <EnergyColumnHeading symbol={<>{prefix}E<sub>gas</sub></>} unit="(Eh)" />
    case "egasKcal":
      return <EnergyColumnHeading symbol={<>{prefix}E<sub>gas</sub></>} unit="(kcal/mol)" />
    case "gasBasisFunctions":
      return <EnergyColumnHeading symbol={<>Basis<sub>gas</sub></>} />
    case "ggasHartree":
      return <EnergyColumnHeading symbol={<>{prefix}G<sub>gas</sub></>} unit="(Eh)" />
    case "ggasKcal":
      return <EnergyColumnHeading symbol={<>{prefix}G<sub>gas</sub></>} unit="(kcal/mol)" />
    case "ggas1mHartree":
      return <EnergyColumnHeading symbol={<>{prefix}G<sub>gas</sub>+1M</>} unit="(Eh)" />
    case "ggas1mKcal":
      return <EnergyColumnHeading symbol={<>{prefix}G<sub>gas</sub>+1M</>} unit="(kcal/mol)" />
    case "esolHartree":
      return <EnergyColumnHeading symbol={<>{prefix}E<sub>sol</sub></>} unit="(Eh)" />
    case "esolKcal":
      return <EnergyColumnHeading symbol={<>{prefix}E<sub>sol</sub></>} unit="(kcal/mol)" />
    case "solBasisFunctions":
      return <EnergyColumnHeading symbol={<>Basis<sub>sol</sub></>} />
    case "gsolKcal":
      return <EnergyColumnHeading symbol={<>{prefix}G<sub>sol</sub></>} unit="(kcal/mol)" />
  }
}
