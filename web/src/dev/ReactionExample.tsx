import { useMemo, useState } from "react"
import { ChartNoAxesCombined, ExternalLink, GitBranch, Maximize2, PanelRight, Table2 } from "lucide-react"
import { defaultEnergyDisplayOptions, energyTableRows, formatRelativeEnergy, type EnergyDisplayOptions } from "@/app/energyDisplay"
import { EnergyTableView } from "@/app/ReportPanels"
import { ChemicalFormula } from "@/app/ChemicalFormula"
import { buildEnergyDiagramModel } from "@/domain/reportExports"
import type { FlowNode } from "@/domain/projectPackages"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PropertyList } from "@/components/ui/property-list"
import { SectionLabel } from "@/components/ui/section-label"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Sidebar } from "@/components/ui/sidebar"
import { ToolButton } from "@/components/ui/tool-button"
import { exampleEdges, exampleNodes } from "./example-path"

const phaseOptions = [{ value: "gas", label: "Gas" }, { value: "solution", label: "Solution" }] as const
const kindLabel = { reactant: "Reactants", transition: "Transition state", product: "Product", intermediate: "Intermediate" }

export function ReactionExample() {
  const [phase, setPhase] = useState<EnergyDisplayOptions["energySource"]>("solution")
  const [selected, setSelected] = useState("ts-endo")
  const [showInspector, setShowInspector] = useState(true)
  const [showTable, setShowTable] = useState(true)
  const { rows, model } = useMemo(() => {
    const rows = energyTableRows(exampleNodes, { ...defaultEnergyDisplayOptions, energySource: phase }, exampleEdges)
    const model = buildEnergyDiagramModel({ projectLabel: "Diels–Alder study", basename: "diels-alder", title: "Endo pathway", nodes: exampleNodes, edges: exampleEdges, rows, files: [] })
    return { rows, model }
  }, [phase])
  const node = exampleNodes.find(node => node.id === selected)!
  const level = model.levels.find(level => level.nodeId === selected)!
  const observable = phase === "solution" ? "ΔG" : "ΔE"
  const selectNode = (id: string) => { setSelected(id); setShowInspector(true) }

  return <div className="catalog-example">
    <header className="catalog-project-bar">
      <div className="catalog-project-name"><GitBranch size={18} aria-hidden="true" /><h2>Diels–Alder study</h2><span>Example project</span></div>
      <div className="catalog-tools" role="group" aria-label="Preview tools">
        <ToolButton label="Show energy table" aria-pressed={showTable} onClick={() => setShowTable(!showTable)}><Table2 size={16} /></ToolButton>
        <ToolButton label="Show node inspector" aria-pressed={showInspector} onClick={() => setShowInspector(!showInspector)}><PanelRight size={16} /></ToolButton>
      </div>
    </header>
    <div className="catalog-example-body" data-inspector={showInspector}>
      <section className="catalog-figure" aria-label="Reaction profile">
        <div className="catalog-figure-header"><div><ChartNoAxesCombined size={16} aria-hidden="true" /><h3>Reaction profile</h3></div>
          <SegmentedControl label="Energy source" options={phaseOptions} value={phase} onChange={setPhase} />
        </div>
        <div className="catalog-plot-unit">{observable} <span>(kcal/mol)</span></div>
        <ProfilePlot model={model} selected={selected} onSelect={selectNode} />
      </section>
      {showInspector && <MiniInspector node={node} relative={level.relative} observable={observable} reference={exampleNodes[0].label} />}
    </div>
    {showTable && <EnergyTableView rows={rows} nodes={exampleNodes} edges={exampleEdges} selectedNodeId={selected} outputUnit="kcal/mol" onSelectNode={selectNode} />}
  </div>
}

// Mirrors InspectorPanels.tsx NodeInspector with the shared primitives: node heading, facts, energy, structure, source.
export function MiniInspector({ node, relative, observable, reference }: {
  node: FlowNode; relative: number | null; observable: "ΔG" | "ΔE"; reference: string
}) {
  const [method, basis] = node.method.split(" / ")
  const value = formatRelativeEnergy(relative, "kcal/mol")
  const sourceName = `${node.id}.log`
  return <Sidebar className="catalog-inspector" aria-label="Node inspector">
    <section aria-label="Node summary">
      <div className="mb-3 flex items-start justify-between gap-2.5">
        <div className="grid min-w-0 gap-1"><SectionLabel>Node</SectionLabel><strong className="text-label leading-snug font-semibold wrap-anywhere text-(--rxn-ink-strong)">{node.label}</strong></div>
        <Badge tone="success" aria-label="Termination normal">Normal</Badge>
      </div>
      <PropertyList items={[["Type", kindLabel[node.kind]], ["Formula", <ChemicalFormula formula={node.formula} />], ["Method", method], ["Basis", basis], ["Solvent", node.solvent], [`${observable} rel`, value]]} />
      <div className="mt-2.5 grid grid-cols-[max-content_max-content_minmax(0,1fr)] gap-x-1.5 gap-y-0.5 border-0 border-t border-solid border-border pt-2.5 text-ui leading-snug font-semibold" aria-label={`${observable} calculation`}>
        <span className="text-muted-foreground">{observable}</span><span className="text-muted-foreground" aria-hidden="true">=</span>
        <code className="font-sans wrap-anywhere">{relative === 0 ? "reference" : `${node.label} − ${reference}`}</code>
        <strong className="col-start-3 text-accent-foreground">{value}</strong>
      </div>
    </section>
    <section className="catalog-inspector-section" aria-label="Structure views">
      <SectionLabel>Structure</SectionLabel>
      <Button variant="soft" size="row" className="mt-2 grid min-h-11 w-full grid-cols-[28px_minmax(0,1fr)] items-center justify-items-start gap-2 rounded-(--rxn-radius-sm) bg-accent/50 p-2 text-left enabled:hover:border-transparent enabled:hover:bg-accent" aria-label="Open 3D Structure">
        <span className="inline-grid size-7 place-items-center rounded-control bg-accent text-accent-foreground" aria-hidden="true"><Maximize2 size={15} /></span>
        <span className="grid min-w-0 gap-0.5"><strong className="truncate text-ui leading-tight font-semibold text-(--rxn-ink-strong)">Open structure</strong><em className="truncate text-caption leading-tight font-medium text-muted-foreground not-italic">2D + 3D preview</em></span>
      </Button>
    </section>
    <section className="catalog-inspector-section" aria-label="Source files">
      <SectionLabel>Source</SectionLabel>
      <div className="mt-1 grid min-h-9 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-1">
        <span className="grid min-w-0 gap-0.5"><strong className="truncate text-ui font-semibold text-(--rxn-ink-strong)">{sourceName}</strong><span className="text-caption font-semibold text-muted-foreground">Solution · Gaussian · parsed</span></span>
        <ToolButton variant="soft" size="icon" className="rounded-menu" label={`Open ${sourceName}`} side="left"><ExternalLink size={14} /></ToolButton>
      </div>
    </section>
  </Sidebar>
}

// Domain rendering: the report energy diagram, not a catalog primitive.
function ProfilePlot({ model, selected, onSelect }: {
  model: ReturnType<typeof buildEnergyDiagramModel>; selected: string; onSelect: (id: string) => void
}) {
  const { levels, links, plot } = model
  const min = Math.min(...levels.map(level => level.relative!))
  const max = Math.max(...levels.map(level => level.relative!))
  const bottom = Math.floor(min / 10) * 10
  const top = Math.ceil(max / 10) * 10
  const ticks = Array.from({ length: (top - bottom) / 10 + 1 }, (_, i) => bottom + i * 10)
  const x = (layoutX: number) => 14 + (layoutX - plot.left) / (plot.right - plot.left) * 72
  const y = (energy: number) => 86 - (energy - bottom) / (top - bottom) * 72
  return <div className="catalog-plot" role="group" aria-label="Reaction energy levels">
    {ticks.map(tick => <div key={tick} className="catalog-gridline" style={{ top: `${y(tick)}%` }} data-zero={tick === 0}><span>{tick}</span></div>)}
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="catalog-connectors">
      {links.map(({ source, target }) => {
        const x1 = x(source.x), x2 = x(target.x), mid = (x1 + x2) / 2
        return <path key={`${source.nodeId}-${target.nodeId}`} d={`M ${x1} ${y(source.relative!)} C ${mid} ${y(source.relative!)} ${mid} ${y(target.relative!)} ${x2} ${y(target.relative!)}`} />
      })}
    </svg>
    {levels.map(level => <button type="button" key={level.nodeId} className="catalog-level" aria-pressed={selected === level.nodeId} aria-label={`${level.label}, ${formatRelativeEnergy(level.relative, "kcal/mol")}`}
      style={{ left: `${x(level.x)}%`, top: `${y(level.relative!)}%` }} onClick={() => onSelect(level.nodeId)}>
      <strong>{level.relative?.toFixed(1)}</strong><i aria-hidden="true" /><span>{level.label}</span>
    </button>)}
  </div>
}
