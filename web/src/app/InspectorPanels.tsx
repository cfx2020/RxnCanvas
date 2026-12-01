import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/ui/empty"
import { Checkbox } from "@/components/ui/input"
import { PropertyList } from "@/components/ui/property-list"
import { SectionLabel } from "@/components/ui/section-label"
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { Sidebar } from "@/components/ui/sidebar"
import { cn } from "@/lib/utils"
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"
import { ChevronDown, ExternalLink, FilePlus2, Maximize2, PanelRight, Pause, PencilLine, Play, RotateCcw, X } from "lucide-react"
import type { FlowNode, SourceFile } from "../domain/projectPackages"
import type { ParseCandidate, SourceParseResult, VibrationalMode } from "../domain/sourceParseTypes"
import { type EnergyDisplayOptions, type EnergyExpressionTerm, type EnergyTableRow, formatEnergy, formatRelativeEnergy } from "./energyDisplay"
import { Molecule3DmolViewer } from "./Molecule3DmolViewer"
import { preload3Dmol } from "./Molecule3DmolViewer.loader"
import { Molecule2DDepiction } from "./Molecule2DDepiction"
import { ChemicalFormula } from "./ChemicalFormula"
import { preloadKetcherEditorHost } from "./KetcherEditorHost.loader"
import { sourceFileDisplayGroupKey, sourceFileLooksLikeSolutionLog } from "./fileDisplay"

export type InspectorMode = "inspector" | "export"

import { candidateReviewKey, nodeKindFromCandidate, type CandidateReviewEntry, type CandidateReviewViewState } from "./importRegistration"

const terminationTone = { normal: "success", error: "danger", running: "warning", unknown: "neutral" } as const

export const InspectorPanel = memo(function InspectorPanel({
  collapsed = false,
  node,
  file,
  rows,
  files,
  energyDisplayOptions,
  onReviewCandidates,
  onOpenStructure,
  onEdit2DStructure,
  onReset2DStructure,
  onOpenSourceFile,
  width,
  minWidth,
  maxWidth,
  onResizePointerDown,
  onResizeStep,
}: {
  collapsed?: boolean
  node: FlowNode | null
  file: SourceFile | null
  rows: EnergyTableRow[]
  files: SourceFile[]
  energyDisplayOptions: EnergyDisplayOptions
  onReviewCandidates: (fileId: string) => void
  onOpenStructure: (nodeId: string) => void
  onEdit2DStructure: (nodeId: string) => void
  onReset2DStructure: (nodeId: string) => void
  onOpenSourceFile: (fileId: string) => void | Promise<void>
  width?: number
  minWidth?: number
  maxWidth?: number
  onResizePointerDown?: (event: PointerEvent<HTMLElement>) => void
  onResizeStep?: (nextWidth: number) => void
}) {
  const nodeRow = node ? rows.find((row) => row.nodeId === node.id) ?? null : null
  const resizeFromKeyboard = (event: KeyboardEvent<HTMLElement>) => {
    if (!onResizeStep || typeof width !== "number") return
    if (event.key === "ArrowLeft") {
      event.preventDefault()
      onResizeStep(width + 12)
    } else if (event.key === "ArrowRight") {
      event.preventDefault()
      onResizeStep(width - 12)
    } else if (event.key === "Home" && typeof minWidth === "number") {
      event.preventDefault()
      onResizeStep(minWidth)
    } else if (event.key === "End" && typeof maxWidth === "number") {
      event.preventDefault()
      onResizeStep(maxWidth)
    }
  }
  const panelStyle = width ? ({ "--rxncanvas-inspector-width": `${width}px` } as CSSProperties) : undefined
  return (
    <Sidebar
      className={`inspector-panel${collapsed ? " is-collapsed" : ""}`}
      aria-label="Inspector"
      aria-hidden={collapsed || undefined}
      inert={collapsed || undefined}
      style={panelStyle}
    >
      {onResizePointerDown ? (
        <div
          className="inspector-resize-handle"
          role="separator"
          aria-label="Resize inspector"
          aria-orientation="vertical"
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={width}
          tabIndex={0}
          title="Drag to resize inspector"
          onPointerDown={onResizePointerDown}
          onKeyDown={resizeFromKeyboard}
        />
      ) : null}
      <NodeInspector
        node={node}
        row={nodeRow}
        file={node ? sourceFileForNode(node, files) : file}
        sourceFiles={node ? sourceFilesForNode(node, files) : sourceFilesForFile(file, files)}
        energyDisplayOptions={energyDisplayOptions}
        onOpenStructure={onOpenStructure}
        onReviewCandidates={onReviewCandidates}
        onOpenSourceFile={onOpenSourceFile}
      />
    </Sidebar>
  )
})

function NodeInspector({
  node,
  row,
  file,
  sourceFiles,
  energyDisplayOptions,
  onOpenStructure,
  onReviewCandidates,
  onOpenSourceFile,
}: {
  node: FlowNode | null
  row: EnergyTableRow | null
  file: SourceFile | null
  sourceFiles: SourceFile[]
  energyDisplayOptions: EnergyDisplayOptions
  onOpenStructure: (nodeId: string) => void
  onReviewCandidates: (fileId: string) => void
  onOpenSourceFile: (fileId: string) => void | Promise<void>
}) {
  const coordinatePreview = node ? sourceCoordinatePreview(node, file) : null
  const overview = node ? nodeComputationOverview(node, file) : null
  if (!node) {
    if (file) {
      return (
        <div className="node-inspector-stack grid">
          <section className="pb-3" aria-label="Source summary">
            <InspectorSectionHeading label="Source" title={file.parse?.label ?? file.name}>
              <Badge tone={terminationTone[file.parse?.terminationStatus ?? "unknown"]}>
                {file.parse?.terminationLabel ?? file.parse?.terminationStatus ?? "source"}
              </Badge>
            </InspectorSectionHeading>
            <PropertyList items={[["File", file.name], ["Type", file.kind], ["Status", file.status],
              ["Objects", file.parse?.objectCount ?? file.parse?.candidates?.length ?? "pending"]]} />
          </section>
          <NodeSourceBrief
            files={sourceFiles}
            onReviewCandidates={onReviewCandidates}
            onOpenSourceFile={onOpenSourceFile}
          />
        </div>
      )
    }
    return (
      <EmptyState icon={PanelRight} title="No node selected" />
    )
  }

  return (
    <div className="node-inspector-stack grid">
      <section className="pb-3" aria-label="Node summary">
        <InspectorSectionHeading label="Node" title={node.label}>
          <Badge tone={terminationTone[overview?.terminationStatus ?? "unknown"]}
            aria-label={`Termination ${overview?.terminationLabel ?? "unknown"}`}
          >
            {overview?.terminationLabel ?? "unknown"}
          </Badge>
        </InspectorSectionHeading>
        <PropertyList items={[
          ["Type", node.kind],
          ["Formula", <FormulaWithCount formula={node.formula} coordinateAtomCount={coordinatePreview?.atomCount ?? null} />],
          ["Method", overview?.method ?? node.method], ["Basis", overview?.basisSet ?? "unavailable"],
          ["Basis functions", overview?.basisFunctions ?? "unavailable"], ["Charge", overview?.charge ?? chargeLabel(node)],
          ["Multiplicity", overview?.multiplicity ?? multiplicityLabel(node)], ["Solvent", node.solvent],
          ["Energy", overview?.energy ?? formatEnergy(node.energyGas, node.energyUnit)],
          ["Free energy", overview?.freeEnergy ?? formatEnergy(node.energySolution, node.energyUnit)],
          ["Job CPU", overview?.jobCpuTime ?? "unavailable"], ["Elapsed", overview?.elapsedTime ?? "unavailable"],
          [energyDisplayOptions.energySource === "solution" ? "ΔG rel" : "ΔE rel", row ? formatRelativeEnergy(row.relative, energyDisplayOptions.outputUnit) : "pending"],
        ]} />
        <NodeEnergyCalculation
          node={node}
          row={row}
          energyDisplayOptions={energyDisplayOptions}
        />
      </section>

      <section className={cn(inspectorDivider, "py-3")} aria-label="Structure views">
        <InspectorSectionHeading label="Structure" className="mb-2" />
        <Button variant="soft" size="row"
          className="grid min-h-11 w-full grid-cols-[28px_minmax(0,1fr)] items-center justify-items-start gap-2 rounded-(--rxn-radius-sm) bg-accent/50 p-2 text-left enabled:hover:border-transparent enabled:hover:bg-accent"
          aria-label="Open 3D Structure"
          onMouseEnter={preload3DmolOnIntent}
          onFocus={preload3DmolOnIntent}
          onClick={() => onOpenStructure(node.id)}
        >
          <span className="inline-grid size-7 place-items-center rounded-control bg-accent text-accent-foreground" aria-hidden="true">
            <Maximize2 size={15} />
          </span>
          <span className="grid min-w-0 gap-0.5">
            <strong className="truncate text-ui leading-tight font-semibold text-(--rxn-ink-strong)">Open structure</strong>
            <em className="truncate text-caption leading-tight font-medium text-muted-foreground not-italic">2D + 3D preview</em>
          </span>
        </Button>
      </section>

      <NodeSourceBrief
        files={sourceFiles}
        onReviewCandidates={onReviewCandidates}
        onOpenSourceFile={onOpenSourceFile}
      />
    </div>
  )
}

// Sections are separated by spacing plus one hairline above every section after the first.
const inspectorDivider = "border-0 border-t border-solid border-border"

function InspectorSectionHeading({ label, title, className, children }: {
  label: string
  title?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <div className={cn("mb-3 flex items-start justify-between gap-2.5", className)}>
      <div className="grid min-w-0 gap-1">
        <SectionLabel>{label}</SectionLabel>
        {title ? <strong className="text-label leading-[1.3] font-semibold wrap-anywhere text-(--rxn-ink-strong)">{title}</strong> : null}
      </div>
      {children}
    </div>
  )
}

function NodeEnergyCalculation({
  node,
  row,
  energyDisplayOptions,
}: {
  node: FlowNode
  row: EnergyTableRow | null
  energyDisplayOptions: EnergyDisplayOptions
}) {
  const symbol = energyDisplayOptions.energySource === "solution" ? "ΔG" : "ΔE"
  const expression = nodeEnergyCalculationExpression(node, row)
  const value = row && !relativeEnergyRoleIsTerm(row.relativeRole)
    ? formatRelativeEnergy(row.relative, energyDisplayOptions.outputUnit)
    : null
  return (
    <div className="mt-3 grid grid-cols-[max-content_max-content_minmax(0,1fr)] items-baseline gap-x-1.5 gap-y-0.5 text-ui leading-[1.3] font-semibold text-muted-foreground" aria-label={`${symbol} calculation`}>
      <span>{symbol}</span>
      <span aria-hidden="true">=</span>
      <code className="min-w-0 font-sans wrap-anywhere text-(--rxn-ink-strong)">{expression}</code>
      {value ? (
        <>
          <span className="col-start-2" aria-hidden="true">=</span>
          <strong className="font-semibold text-accent-foreground">{value}</strong>
        </>
      ) : null}
    </div>
  )
}

function nodeEnergyCalculationExpression(node: FlowNode, row: EnergyTableRow | null): string {
  if (!row) return "pending"
  if (row.relativeRole === "addition-term") return `${node.label} is an added term`
  if (row.relativeRole === "release-term") return `${node.label} is a released term`
  if (row.relativeRole === "participant-term") return `${node.label} is a side species term`
  if (row.relativeExpressionTerms.length === 0) return "reference"
  return energyExpressionTermsLabel(row.relativeExpressionTerms)
}

function energyExpressionTermsLabel(terms: EnergyExpressionTerm[]): string {
  return terms.map((term, index) => {
    const sign = term.coefficient < 0 ? "-" : "+"
    const magnitude = Math.abs(term.coefficient)
    const coefficient = Math.abs(magnitude - 1) < 1e-9 ? "" : `${formatExpressionCoefficient(magnitude)} `
    const label = `${coefficient}${term.label}`
    return index === 0
      ? (sign === "-" ? `- ${label}` : label)
      : `${sign} ${label}`
  }).join(" ")
}

function formatExpressionCoefficient(value: number): string {
  return Number.isInteger(value) ? String(value) : Number(value.toFixed(6)).toString()
}

function relativeEnergyRoleIsTerm(role: EnergyTableRow["relativeRole"]): boolean {
  return role === "addition-term" || role === "release-term" || role === "participant-term"
}

type NodeComputationOverview = {
  method: string
  basisSet: string | null
  basisFunctions: string | null
  charge: string
  multiplicity: string
  energy: string
  freeEnergy: string
  jobCpuTime: string | null
  elapsedTime: string | null
  terminationLabel: string
  terminationStatus: "normal" | "error" | "running" | "unknown"
}

function nodeComputationOverview(node: FlowNode, file: SourceFile | null): NodeComputationOverview {
  const methodBasis = splitMethodBasis(node.method)
  const terminationStatus = file?.parse?.terminationStatus ?? "unknown"
  const energyHartree = node.energyTable?.egasHartree
    ?? (node.energyUnit === "hartree" ? node.energyGas : null)
  const freeEnergyHartree = node.energyTable?.gsolHartree
    ?? node.energyTable?.ggasHartree
    ?? (node.energyUnit === "hartree" ? node.energySolution : null)

  return {
    method: methodBasis.method,
    basisSet: methodBasis.basisSet,
    basisFunctions: basisFunctionCountLabel(node),
    charge: chargeLabel(node),
    multiplicity: multiplicityLabel(node),
    energy: formatHartreeOrEnergy(energyHartree, node.energyGas, node.energyUnit),
    freeEnergy: formatHartreeOrEnergy(freeEnergyHartree, node.energySolution, node.energyUnit),
    jobCpuTime: file?.parse?.jobCpuTime ?? null,
    elapsedTime: file?.parse?.elapsedTime ?? null,
    terminationLabel: file?.parse?.terminationLabel ?? terminationStatus,
    terminationStatus,
  }
}

function FormulaWithCount({ formula, coordinateAtomCount }: { formula: string; coordinateAtomCount: number | null }) {
  const atomCount = formulaAtomCount(formula) ?? coordinateAtomCount
  return (
    <span className="flex min-w-0 flex-wrap items-baseline justify-end gap-x-1.5 [&_sub]:text-[0.68em] [&_sub]:leading-0">
      <ChemicalFormula formula={formula} />
      {typeof atomCount === "number" ? <em className="text-small font-medium whitespace-nowrap text-muted-foreground not-italic">({atomCount})</em> : null}
    </span>
  )
}

function formulaAtomCount(formula: string): number | null {
  let count = 0
  let matched = false
  for (const match of formula.matchAll(/([A-Z][a-z]?)(\d*)/g)) {
    const atomCount = match[2] ? Number.parseInt(match[2], 10) : 1
    if (!Number.isInteger(atomCount) || atomCount <= 0) return null
    count += atomCount
    matched = true
  }
  return matched ? count : null
}

function splitMethodBasis(value: string): { method: string; basisSet: string | null } {
  const trimmed = value.trim()
  const slash = trimmed.match(/^([^/\s]+)\s*\/\s*(\S.+)$/)
  if (!slash) return { method: trimmed || "unavailable", basisSet: null }
  return { method: slash[1], basisSet: slash[2].trim() || null }
}

function chargeLabel(node: FlowNode): string {
  return node.charge == null ? "unknown" : String(node.charge)
}

function multiplicityLabel(node: FlowNode): string {
  return node.spinMultiplicity == null ? "unknown" : String(node.spinMultiplicity)
}

function basisFunctionCountLabel(node: FlowNode): string | null {
  const value = node.energyTable?.solBasisFunctions ?? node.energyTable?.gasBasisFunctions
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString() : null
}

function formatHartreeOrEnergy(
  hartreeValue: number | null | undefined,
  fallbackValue: number | null,
  fallbackUnit: FlowNode["energyUnit"],
): string {
  if (typeof hartreeValue === "number" && Number.isFinite(hartreeValue)) return `${hartreeValue.toFixed(6)} Eh`
  return formatEnergy(fallbackValue, fallbackUnit)
}

function NodeSourceBrief({
  files,
  onReviewCandidates,
  onOpenSourceFile,
}: {
  files: SourceFile[]
  onReviewCandidates: (fileId: string) => void
  onOpenSourceFile: (fileId: string) => void | Promise<void>
}) {
  if (files.length === 0) {
    return (
      <section className={cn(inspectorDivider, "flex items-center gap-2 pt-3 text-ui text-muted-foreground")} aria-label="Source inspector">
        <FilePlus2 size={16} aria-hidden="true" />
        <strong className="font-semibold">No source linked</strong>
      </section>
    )
  }
  return (
    <section className={cn(inspectorDivider, "pt-3")} aria-label="Source inspector">
      <div className="grid gap-1">
        <SectionLabel>Source</SectionLabel>
        {files.map((file) => {
          const canOpenRaw = Boolean(file.storedPath || file.sourcePath)
          const candidateCount = file.parse?.objectCount ?? file.parse?.candidates?.length ?? 0
          const sourceLabel = sourceFileLooksLikeSolutionLog(file) ? "Sol" : "Gas"
          return (
            <div className="grid min-h-9 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-1" key={file.id}>
              <div className="grid min-w-0 gap-px">
                <strong className="truncate text-ui leading-[1.22] font-semibold text-(--rxn-ink-strong)">{file.name}</strong>
                <em className="truncate text-caption leading-[1.2] font-medium text-muted-foreground not-italic">{sourceLabel} · {file.kind} · {file.status}</em>
              </div>
              <span className="flex items-center gap-1.5">
                {candidateCount > 1 ? (
                  <Button variant="outline" size="icon-sm" className="font-semibold tabular-nums"
                    aria-label={files.length > 1 ? `Review candidates for ${file.name}` : "Review candidates"}
                    title="Review candidates"
                    onClick={() => onReviewCandidates(file.id)}
                  >
                    {candidateCount}
                  </Button>
                ) : null}
                <Button variant="soft" size="icon" className="rounded-menu"
                  aria-label={files.length > 1 ? `Open ${sourceLabel.toLowerCase()} source with external app` : "Open with external app"}
                  disabled={!canOpenRaw}
                  title={canOpenRaw ? "Open with external app" : "No project copy or source path is available"}
                  onClick={() => void onOpenSourceFile(file.id)}
                >
                  <ExternalLink size={14} aria-hidden="true" />
                </Button>
              </span>
            </div>
          )
        })}
      </div>
    </section>
  )
}

export function CandidateReviewSheet({
  review,
  busy,
  onToggleCandidate,
  onClose,
  onRegisterSelected,
  onRegisterAll,
}: {
  review: CandidateReviewViewState
  busy: boolean
  onToggleCandidate: (key: string) => void
  onClose: () => void
  onRegisterSelected: () => void
  onRegisterAll: () => void
}) {
  const selectedCount = review.selectedKeys.length
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!busy) return
    const activeElement = document.activeElement
    const activeElementDisabled = (
      activeElement instanceof HTMLButtonElement
      || activeElement instanceof HTMLInputElement
    ) && activeElement.disabled
    if (!sheetRef.current?.contains(activeElement) || activeElementDisabled) {
      closeButtonRef.current?.focus({ preventScroll: true })
    }
  }, [busy])

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent ref={sheetRef} aria-describedby={undefined} className="w-[min(40rem,calc(100vw-2rem))]" onPointerDownOutside={event => event.preventDefault()}>
        <header className="candidate-review-header">
          <div>
            <DialogTitle>Import candidates</DialogTitle>
            <strong>{review.entries.length} candidates</strong>
          </div>
          <Button variant="ghost" size="icon-sm" ref={closeButtonRef} onClick={onClose} aria-label="Close import candidates">
            <ChevronDown size={18} aria-hidden="true" />
          </Button>
        </header>

        <div className="candidate-review-list">
          {review.entries.map((entry) => {
            const key = candidateReviewKey(entry)
            const selected = review.selectedKeys.includes(key)
            return (
              <label key={key} className={selected ? "candidate-option is-selected" : "candidate-option"}>
                <Checkbox
                  checked={selected}
                  disabled={busy}
                  onChange={() => onToggleCandidate(key)}
                  aria-label={`Select ${entry.candidate.label}`}
                />
                <span className="candidate-option-main">
                  <strong>{entry.candidate.label}</strong>
                  <span>{entry.file.name}</span>
                </span>
                <span className="candidate-option-meta">
                  <em>{candidateKindLabel(entry)}</em>
                  <code>{candidateEnergyLabel(entry.candidate)}</code>
                  <span>{coordinatePreviewLabel(entry.candidate)}</span>
                </span>
              </label>
            )
          })}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>Later</Button>
          <Button variant="default" size="sm" onClick={onRegisterSelected} disabled={busy || selectedCount === 0}>
            {busy ? "Registering..." : "Register selected"}
          </Button>
          <Button variant="outline" size="sm" onClick={onRegisterAll} disabled={busy}>
            Register all
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function candidateKindLabel(entry: CandidateReviewEntry): string {
  const kind = nodeKindFromCandidate(entry.candidate, entry.parsed.kind)
  return entry.candidate.roleHint && entry.candidate.roleHint !== "unknown"
    ? `${kind} / ${entry.candidate.roleHint}`
    : kind
}

function candidateEnergyLabel(candidate: ParseCandidate): string {
  return formatEnergy(candidate.energySolution ?? candidate.energyGas, candidate.energyUnit)
}

function coordinatePreviewLabel(candidate: ParseCandidate): string {
  const preview = candidate.coordinatePreview
  if (!preview) return "No coordinates"
  return `${preview.atomCount} atoms`
}

export function StructurePreviewDialog({
  node,
  file,
  abbreviateGroups = true,
  onClose,
  onEdit2DStructure,
  onReset2DStructure,
  onHydrateSourceParse,
}: {
  node: FlowNode
  file: SourceFile | null
  abbreviateGroups?: boolean
  onClose: () => void
  onEdit2DStructure?: (nodeId: string, returnFocusTo?: HTMLElement | null) => void
  onReset2DStructure?: (nodeId: string) => void
  onHydrateSourceParse?: (file: SourceFile) => Promise<SourceParseResult | null>
}) {
  const coordinatePreview = sourceCoordinatePreview(node, file)
  const [hydratedParse, setHydratedParse] = useState<SourceParseResult | null>(null)
  useEffect(() => {
    setHydratedParse(null)
    if (!file || !onHydrateSourceParse || coordinatePreview?.structureIndex === undefined) return
    let canceled = false
    void onHydrateSourceParse(file).then(parse => { if (!canceled) setHydratedParse(parse) }).catch(() => {})
    return () => { canceled = true }
  }, [file?.id, file?.checksum, onHydrateSourceParse, coordinatePreview?.structureIndex])
  const [hydratingVibration, setHydratingVibration] = useState(false)
  const hydratedCoordinatePreview = hydratedParse ? sourceCoordinatePreview(node, { ...(file ?? fallbackSourceFile(node)), parse: hydratedParse }) : null
  const vibrationPreview = hydratedCoordinatePreview ?? coordinatePreview
  const coordinateAtoms = vibrationPreview?.atoms ?? []
  const defaultVibrationMode = useMemo(() => {
    const modes = vibrationPreview?.vibrationModes ?? []
    return modes[0] ?? null
  }, [vibrationPreview?.vibrationModes])
  const [vibrationPlaying, setVibrationPlaying] = useState(false)
  const ketcherPreloadTimerRef = useRef<number | null>(null)
  const [opener] = useState(() => document.activeElement instanceof HTMLElement ? document.activeElement : null)
  const hasManualStructure = Boolean(node.manualStructureKet || node.manualStructureMolfile || node.manualStructureCdxml)
  const canAttemptVibrationHydration = Boolean(file && onHydrateSourceParse && defaultVibrationMode && !vibrationalModeHasFullDisplacements(defaultVibrationMode, coordinateAtoms.length))
  const playableVibrationMode = defaultVibrationMode && vibrationalModeHasFullDisplacements(defaultVibrationMode, coordinateAtoms.length) ? defaultVibrationMode : null

  const toggleVibration = useCallback(async () => {
    if (!defaultVibrationMode) return
    if (playableVibrationMode) {
      setVibrationPlaying((playing) => !playing)
      return
    }
    if (!file || !onHydrateSourceParse || hydratingVibration) return
    setHydratingVibration(true)
    try {
      const parse = await onHydrateSourceParse(file)
      if (parse) {
        setHydratedParse(parse)
        const hydratedPreview = sourceCoordinatePreview(node, { ...file, parse })
        const hydratedMode = hydratedPreview?.vibrationModes?.[0] ?? null
        if (vibrationalModeHasFullDisplacements(hydratedMode, coordinateAtoms.length)) {
          setVibrationPlaying(true)
        }
      }
    } finally {
      setHydratingVibration(false)
    }
  }, [coordinateAtoms.length, defaultVibrationMode, file, hydratingVibration, node, onHydrateSourceParse, playableVibrationMode])

  const edit2DStructure = () => {
    onEdit2DStructure?.(node.id, opener)
  }

  const cancelKetcherHoverPreload = useCallback(() => {
    if (ketcherPreloadTimerRef.current === null) return
    window.clearTimeout(ketcherPreloadTimerRef.current)
    ketcherPreloadTimerRef.current = null
  }, [])

  const preloadKetcherNow = useCallback(() => {
    cancelKetcherHoverPreload()
    void preloadKetcherEditorHost().catch(() => undefined)
  }, [cancelKetcherHoverPreload])

  const scheduleKetcherHoverPreload = useCallback(() => {
    if (ketcherPreloadTimerRef.current !== null) return
    ketcherPreloadTimerRef.current = window.setTimeout(() => {
      ketcherPreloadTimerRef.current = null
      void preloadKetcherEditorHost().catch(() => undefined)
    }, 200)
  }, [])

  useEffect(() => {
    setHydratedParse(null)
    setVibrationPlaying(false)
  }, [file?.id, node.id])

  useEffect(() => {
    if (!playableVibrationMode) setVibrationPlaying(false)
  }, [playableVibrationMode])

  useEffect(() => cancelKetcherHoverPreload, [cancelKetcherHoverPreload])

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent aria-describedby={undefined} className="w-[min(48rem,calc(100vw-2rem))]">
        <header className="structure-preview-header">
          <div>
            <DialogTitle className="m-0 text-ui text-muted-foreground">3D Structure</DialogTitle>
            <strong>{node.label}</strong>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Close 3D Structure" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </Button>
        </header>
        <div className="structure-preview-body">
          <article className="structure-dialog-pane structure-dialog-pane-2d" aria-label="2D structure">
            <Molecule2DDepiction
              atoms={coordinateAtoms}
              formula={node.formula}
              manualMolfile={node.manualStructureMolfile}
              charge={node.charge}
              spinMultiplicity={node.spinMultiplicity}
              abbreviateGroups={abbreviateGroups}
              label={node.label}
              width={264}
              height={236}
              className="structure-dialog-2d-depiction"
              emptyText="2D unavailable"
            />
            <span className="structure-dialog-preview-actions structure-dialog-preview-actions-2d">
              {hasManualStructure ? (
                <Button variant="outline" size="icon-sm"
                  aria-label={`Reset 2D structure for ${node.label}`}
                  title={`Reset 2D structure for ${node.label}`}
                  onClick={() => onReset2DStructure?.(node.id)}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                </Button>
              ) : null}
              {onEdit2DStructure ? (
                <Button variant="outline" size="icon-sm"
                  aria-label={`Edit 2D structure for ${node.label}`}
                  title={`Edit 2D structure for ${node.label}`}
                  onMouseEnter={scheduleKetcherHoverPreload}
                  onMouseLeave={cancelKetcherHoverPreload}
                  onFocus={preloadKetcherNow}
                  onClick={edit2DStructure}
                >
                  <PencilLine size={14} aria-hidden="true" />
                </Button>
              ) : null}
            </span>
          </article>
          <article className="structure-dialog-pane structure-dialog-pane-3d" aria-label="3D structure">
            <Molecule3DmolViewer
              atoms={coordinateAtoms}
              formula={node.formula}
              sourceName={file?.name ?? node.label}
              vibrationMode={playableVibrationMode}
              vibrationPlaying={vibrationPlaying}
            />
            <span className="structure-dialog-preview-actions structure-dialog-preview-actions-3d">
              <Button variant="outline" size="icon-sm" aria-pressed={vibrationPlaying}
                aria-label={vibrationPlaying ? "Pause vibration" : "Play vibration"}
                title={vibrationActionTitle(defaultVibrationMode, playableVibrationMode, canAttemptVibrationHydration, hydratingVibration, vibrationPlaying)}
                disabled={!defaultVibrationMode || hydratingVibration || (!playableVibrationMode && !canAttemptVibrationHydration)}
                onClick={toggleVibration}
              >
                {vibrationPlaying ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              </Button>
            </span>
          </article>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function preload3DmolOnIntent() {
  void preload3Dmol().catch(() => undefined)
}


function vibrationalModeHasFullDisplacements(mode: VibrationalMode | null | undefined, atomCount: number): boolean {
  return atomCount > 0 && Array.isArray(mode?.displacements) && mode.displacements.length === atomCount
}

function vibrationActionTitle(
  mode: VibrationalMode | null,
  playableMode: VibrationalMode | null,
  canHydrate: boolean,
  hydrating: boolean,
  playing: boolean,
): string {
  if (!mode) return "没有振动数据，请重新导入频率输出文件"
  if (hydrating) return "正在读取完整振动数据…"
  if (playableMode) return playing ? "暂停振动" : "播放振动"
  if (canHydrate) return "读取并播放振动"
  return "振动位移未载入；请重新导入频率输出文件"
}

function fallbackSourceFile(node: FlowNode): SourceFile {
  return {
    id: node.sourceFileId ?? "source",
    name: node.label,
    kind: "Raw",
    size: 0,
    status: "staged",
    preview: "",
  }
}

export function sourceFileForNode(node: FlowNode, files: SourceFile[]): SourceFile | null {
  return node.sourceFileId ? files.find((file) => file.id === node.sourceFileId) ?? null : null
}

export function sourceFilesForNode(node: FlowNode, files: SourceFile[]): SourceFile[] {
  const file = sourceFileForNode(node, files)
  return sourceFilesForFile(file, files)
}

function sourceFilesForFile(file: SourceFile | null, files: SourceFile[]): SourceFile[] {
  if (!file) return []
  const groupKey = sourceFileDisplayGroupKey(file)
  return files
    .filter((candidate) => sourceFileDisplayGroupKey(candidate) === groupKey)
    .sort((left, right) => Number(sourceFileLooksLikeSolutionLog(left)) - Number(sourceFileLooksLikeSolutionLog(right)))
}

export function sourceCoordinatePreview(node: FlowNode, file: SourceFile | null) {
  const parse = file?.parse
  if (!parse) return null
  const candidate = node.sourceCandidateId
    ? parse.candidates.find((item) => item.candidateId === node.sourceCandidateId)
    : undefined
  return candidate?.coordinatePreview ?? parse.coordinatePreview
}
