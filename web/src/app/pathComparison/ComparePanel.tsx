import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ChevronLeft, ChevronRight, Columns2, Columns3, Pause, PencilLine, Play, RotateCcw } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { SelectMenu } from '@/components/ui/select-menu'
import { ToolButton } from '@/components/ui/tool-button'
import { Molecule2DDepiction } from '@/app/Molecule2DDepiction'
import { Molecule3DmolViewer } from '@/app/Molecule3DmolViewer'
import { vibrationalModeHasDisplacements } from '@/domain/vibrations'
import type { SourceParseResult, VibrationalMode } from '@/domain/sourceParseTypes'
import type { SourceFile } from '@/domain/projectPackages'
import { sourceCoordinatePreview } from '../InspectorPanels'
import { barrierOf, convert, numberText, quantity, unitLabel, type Model, type Phase, type Route, type State, type Unit } from './model'

export type Mode = '2d' | '3d'
type StructureSource = { file: SourceFile | null; abbreviateGroups: boolean; hydrate: (file: SourceFile) => Promise<SourceParseResult | null> }

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, size] as const
}

const frequencyText = (m: VibrationalMode) => `${numberText(m.frequencyCm1, 1)} cm⁻¹`

function StructureCard({ state, file, hydrate, abbreviateGroups, route, model, phase, unit, decimals: digits, mode, active, visible = true, onActivate, onHover, onEdit, onReset }: StructureSource & {
  state: State; route: Route; model: Model; phase: Phase; unit: Unit; decimals: number; mode: Mode; active: boolean; visible?: boolean
  onActivate: () => void; onHover: (id: string | null) => void
  onEdit: (from: HTMLElement) => void; onReset: () => void
}) {
  const [stage, size] = useSize<HTMLDivElement>()
  const node = state.node
  const manual = node.manualStructureMolfile || node.manualStructureKet || node.manualStructureCdxml
  const [detail, setDetail] = useState<SourceParseResult | null>(null)
  const [detailError, setDetailError] = useState(false)
  const preview = sourceCoordinatePreview(node, file)
  const needsDetails = visible && mode === '3d' && preview?.structureIndex !== undefined
  useEffect(() => {
    setDetail(null); setDetailError(false)
    if (!file || !needsDetails) return
    let live = true
    void hydrate(file).then(parse => { if (live) setDetail(parse) }).catch(() => { if (live) setDetailError(true) })
    return () => { live = false }
  }, [file?.id, file?.checksum, needsDetails, hydrate])
  const structure = detail && file ? sourceCoordinatePreview(node, { ...file, parse: detail }) : preview
  const atoms = structure?.atoms ?? [], modes = structure?.vibrationModes ?? []
  const firstPlayable = Math.max(0, modes.findIndex(m => atoms.length > 0 && vibrationalModeHasDisplacements(m, atoms.length)))
  const [modeIndex, setModeIndex] = useState(firstPlayable)
  const [playing, setPlaying] = useState(false)
  const vibration = modes[modeIndex] ?? null
  const playable = atoms.length > 0 && !!vibration && vibrationalModeHasDisplacements(vibration, atoms.length)
  useEffect(() => { setModeIndex(firstPlayable); setPlaying(false) }, [state.id, firstPlayable])
  useEffect(() => { if (mode === '2d' || !visible) setPlaying(false) }, [mode, visible])
  const q = quantity(phase)
  const barrier = state.ts ? barrierOf(state, route, model.byId, phase) : null
  const label = playable ? (playing ? `Pause vibration of ${state.name}` : `Play vibration of ${state.name}`) : 'No atomic displacements for this mode'
  return (
    <article className="structure-card" data-active={active || undefined} data-ts={state.ts || undefined} data-node={state.id}
      data-dc-id={`structure-${state.name}`} style={{ '--series': `var(--series-${state.group})` } as CSSProperties}
      onPointerEnter={() => onHover(state.id)} onPointerLeave={() => onHover(null)} onFocusCapture={onActivate} onPointerDownCapture={onActivate}>
      <header className="structure-head">
        <h3 className="structure-name">
          <span className="structure-series-dot" aria-hidden="true" title="Path color in the energy plot" />
          <span className="structure-name-text" title={state.name}>{state.name}</span>
        </h3>
        <span className="structure-energy"><span>{q}</span>{numberText(convert(state[phase], unit), digits)}</span>
        <div className="structure-actions" lang="en">
          {mode === '2d' ? <>
            {manual && <ToolButton size="tool-sm" variant="ghost" label={`Restore ${state.name}`} hint="Restore structure" onClick={onReset} data-dc-id={`reset-${state.name}`}><RotateCcw size={15} /></ToolButton>}
            <ToolButton size="tool-sm" variant="ghost" label={`Edit 2D structure of ${state.name}`} hint="Edit 2D structure" onClick={(e) => onEdit(e.currentTarget)} data-dc-id={`edit-${state.name}`}><PencilLine size={15} /></ToolButton>
          </> : <>
            <SelectMenu
              label={`Vibration of ${state.name}`}
              size="compact"
              align="end"
              value={String(modeIndex)}
              disabled={!modes.length}
              data-dc-id={`frequency-${state.name}`}
              className="max-w-32 gap-0.5 px-0.5 [&_[data-chevron]]:size-2.5"
              options={modes.length
                ? modes.map((m, i) => {
                    const ok = atoms.length > 0 && vibrationalModeHasDisplacements(m, atoms.length)
                    return { value: String(i), label: `${frequencyText(m)}${ok ? '' : ' · no displacements'}`, triggerLabel: frequencyText(m), disabled: !ok }
                  })
                : [{ value: '0', label: detailError ? 'Load failed' : 'No modes', disabled: true }]}
              onValueChange={(next) => { setPlaying(false); setModeIndex(Number(next)) }}
            />
            <ToolButton size="tool-sm" variant="tool" className="w-6" label={label} hint={playable ? (playing ? 'Pause' : 'Play vibration') : label} disabled={!playable}
              aria-pressed={playing} onClick={() => setPlaying((p) => !p)} data-dc-id={`play-${state.name}`}>{playing ? <Pause size={15} /> : <Play size={15} />}</ToolButton>
          </>}
        </div>
      </header>
      <div className="structure-stage" ref={stage}>
        {size.width > 0 && size.height > 0 && (mode === '2d'
          ? <Molecule2DDepiction atoms={atoms} formula={node.formula} manualMolfile={node.manualStructureMolfile} label={state.name}
              charge={node.charge} spinMultiplicity={node.spinMultiplicity} abbreviateGroups={abbreviateGroups}
              width={Math.max(40, size.width - 24)} height={Math.max(40, size.height - 32)} className="structure-art" />
          : <Molecule3DmolViewer atoms={atoms} formula={node.formula} sourceName={state.name} compact
              vibrationMode={playable ? vibration : null} vibrationPlaying={visible && playable && playing} />)}
      </div>
      {barrier && (() => {
        const barrierValueText = numberText(convert(barrier.value, unit), digits)
        const barrierTooltip = `${q}‡ ${barrierValueText} ${unitLabel(unit)} from ${barrier.ref.name}`
        return (
          <p className="structure-barrier" title={barrierTooltip} aria-label={barrierTooltip} data-dc-id={`barrier-readout-${state.name}`}>
            <b>{barrierValueText}</b>
          </p>
        )
      })()}
      {manual && <span className="structure-edited">Edited</span>}
    </article>
  )
}

export function CompareControlsBar({
  mode,
  size,
  start,
  shownCount,
  totalCount,
  onMode,
  onSize,
  onMove,
}: {
  mode: Mode
  size: number
  start: number
  shownCount: number
  totalCount: number
  onMode: (m: Mode) => void
  onSize: (n: number) => void
  onMove: (start: number) => void
}) {
  const last = Math.max(0, totalCount - size)
  return (
    <div className="compare-bar" data-dc-id="compare-bar">
      <SegmentedControl
        label="Structure view"
        value={mode}
        onChange={onMode}
        options={[{ value: '2d', label: '2D' }, { value: '3d', label: '3D' }]}
      />
      <div className="compare-count" role="group" aria-label="Structures shown">
        <ToolButton size="tool-sm" label="Compare two" aria-pressed={size === 2} onClick={() => onSize(2)}><Columns2 size={15} /></ToolButton>
        <ToolButton size="tool-sm" label="Compare three" aria-pressed={size === 3} onClick={() => onSize(3)}><Columns3 size={15} /></ToolButton>
      </div>
      <div className="compare-step">
        <ToolButton size="tool-sm" label="Previous on route" disabled={start <= 0} onClick={() => onMove(start - 1)} data-dc-id="step-back"><ChevronLeft size={15} /></ToolButton>
        <span className="compare-position" aria-live="polite">{start + 1}–{start + shownCount}<span> / {totalCount}</span></span>
        <ToolButton size="tool-sm" label="Next on route" disabled={start >= last} onClick={() => onMove(start + 1)} data-dc-id="step-forward"><ChevronRight size={15} /></ToolButton>
      </div>
    </div>
  )
}

export function ComparePanel({ model, route, start, size, phase, unit, decimals, mode, sources, abbreviateGroups, hydrate, activeId, visible = true, onMove, onActivate, onHover, onEdit, onReset, panelRef }: Pick<StructureSource, 'hydrate' | 'abbreviateGroups'> & {
  model: Model; route: Route; start: number; size: number; phase: Phase; unit: Unit; decimals: number; mode: Mode
  sources: Map<string, SourceFile>; activeId: string | null; visible?: boolean
  onMove: (start: number) => void
  onActivate: (id: string) => void; onHover: (id: string | null) => void
  onEdit: (state: State, from: HTMLElement) => void; onReset: (id: string) => void
  panelRef?: React.RefObject<HTMLElement | null>
}) {
  const ids = route.ids.slice(start, start + size)
  const strip = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const scroller = strip.current?.parentElement
    const stop = strip.current?.children[Math.min(route.ids.length - 1, start + Math.floor(size / 2))]
    if (!scroller || !stop) return
    const bounds = scroller.getBoundingClientRect(), item = stop.getBoundingClientRect()
    if (item.left < bounds.left || item.right > bounds.right) scroller.scrollLeft += item.left - bounds.left + (item.width - bounds.width) / 2
  }, [start, size, route.key])
  const last = Math.max(0, route.ids.length - size)
  return (
    <section ref={panelRef} className="compare" aria-label="Structures" data-dc-id="compare" style={{ '--series': `var(--series-${route.series})` } as CSSProperties}>
      <div className="compare-cards" data-count={ids.length}>
        {ids.map((id) => {
          const state = model.byId.get(id)!
          return <StructureCard key={`${mode}:${id}`} state={state} file={sources.get(state.node.sourceFileId ?? '') ?? null} abbreviateGroups={abbreviateGroups} hydrate={hydrate} route={route} model={model} phase={phase} unit={unit}
            decimals={decimals} mode={mode} active={activeId === id} visible={visible} onActivate={() => onActivate(id)} onHover={onHover}
            onEdit={(from) => onEdit(state, from)} onReset={() => onReset(id)} />
        })}
      </div>
      <nav className="route-strip" aria-label={`${route.name} route`} data-dc-id="route-strip">
        <ol ref={strip}>
          {route.ids.map((id, i) => {
            const s = model.byId.get(id)!
            const inside = i >= start && i < start + size
            return <li key={`${i}:${id}`} data-index={i}>
              <button type="button" className="route-stop ui-control" data-inside={inside || undefined} data-branch={i >= route.start || undefined}
                aria-current={inside ? 'step' : undefined} style={{ '--series': `var(--series-${s.group})` } as CSSProperties}
                onClick={() => onMove(Math.max(0, Math.min(i - Math.floor((size - 1) / 2), last)))}>
                <span className="route-stop-name">{s.name}</span>
                <span className="route-stop-energy">{numberText(convert(s[phase], unit), decimals)}</span>
              </button>
            </li>
          })}
        </ol>
      </nav>
    </section>
  )
}
