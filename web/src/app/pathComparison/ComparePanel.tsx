import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Columns2, Columns3, Link2, Maximize2, Minimize2, Pause, PencilLine, Play, RotateCcw, Unlink2 } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { SelectMenu, type SelectMenuOption } from '@/components/ui/select-menu'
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

function StructureCard({ state, file, hydrate, abbreviateGroups, route, model, phase, unit, decimals: digits, mode, active, visible, selectionOptions, slot, onSelect, onActivate, onHover, onEdit, onReset }: StructureSource & {
  state: State; route?: Route; model: Model; phase: Phase; unit: Unit; decimals: number; mode: Mode | 'both'; active: boolean; visible: boolean
  selectionOptions?: SelectMenuOption[]; slot: number; onSelect: (id: string) => void
  onActivate: () => void; onHover: (id: string | null) => void
  onEdit: (from: HTMLElement) => void; onReset: () => void
}) {
  const [stage, size] = useSize<HTMLDivElement>()
  const node = state.node
  const manual = node.manualStructureMolfile || node.manualStructureKet || node.manualStructureCdxml
  const [detail, setDetail] = useState<SourceParseResult | null>(null)
  const [detailError, setDetailError] = useState(false)
  const preview = sourceCoordinatePreview(node, file)
  const needsDetails = visible && mode !== '2d' && preview?.structureIndex !== undefined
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
  const barrier = state.ts && route ? barrierOf(state, route, model.byId, phase) : null
  const label = playable ? (playing ? `Pause vibration of ${state.name}` : `Play vibration of ${state.name}`) : 'No atomic displacements for this mode'
  const vibrationControls = mode !== '2d' && (
    <div className="structure-actions" lang="en">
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
    </div>
  )
  const viewer = mode !== '2d' && <Molecule3DmolViewer atoms={atoms} formula={node.formula} sourceName={state.name} compact
    vibrationMode={playable ? vibration : null} vibrationPlaying={visible && playable && playing} />
  return (
    <article className="structure-card" aria-label={`Structure window ${slot + 1}: ${state.name}`} data-active={active || undefined} data-ts={state.ts || undefined} data-node={state.id}
      data-dc-id={`structure-${state.name}`} style={{ '--series': `var(--series-${state.group})` } as CSSProperties}
      onPointerEnter={() => onHover(state.id)} onPointerLeave={() => onHover(null)} onFocusCapture={onActivate} onPointerDownCapture={onActivate}>
      <header className="structure-head">
        <h3 className="structure-name" title={state.name}>
          <span className="structure-series-dot" aria-hidden="true" title="Path color in the energy plot" />
          {selectionOptions ? <SelectMenu
            label={`Structure in window ${slot + 1}`}
            value={state.id}
            options={selectionOptions}
            onValueChange={onSelect}
            size="compact"
            tooltip={state.name}
            className="min-w-0 shrink gap-0.5 border-transparent bg-transparent px-0 text-[length:var(--rxn-font-label)] font-(--rxn-weight-strong) enabled:hover:border-transparent aria-expanded:border-transparent data-[state=open]:border-transparent [&_[data-chevron]]:size-2.5"
          /> : <span className="structure-name-text" title={state.name}>{state.name}</span>}
        </h3>
        <span className="structure-energy"><span>{q}</span>{numberText(convert(state[phase], unit), digits)}</span>
        {mode === '3d' ? vibrationControls : (
          <div className="structure-actions" lang="en">
            {manual && <ToolButton size="tool-sm" variant="ghost" label={`Restore ${state.name}`} hint="Restore structure" onClick={onReset} data-dc-id={`reset-${state.name}`}><RotateCcw size={15} /></ToolButton>}
            <ToolButton size="tool-sm" variant="ghost" label={`Edit 2D structure of ${state.name}`} hint="Edit 2D structure" onClick={(e) => onEdit(e.currentTarget)} data-dc-id={`edit-${state.name}`}><PencilLine size={15} /></ToolButton>
          </div>
        )}
      </header>
      <div className="structure-stage" ref={stage}>
        {size.width > 0 && size.height > 0 && (mode === '3d' ? viewer : (
          <Molecule2DDepiction atoms={atoms} formula={node.formula} manualMolfile={node.manualStructureMolfile} label={state.name}
            charge={node.charge} spinMultiplicity={node.spinMultiplicity} abbreviateGroups={abbreviateGroups}
            width={Math.max(40, size.width - 24)} height={Math.max(40, size.height - 32)} className="structure-art" />
        ))}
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
      </div>
      {mode === 'both' && <>
        <div className="structure-head structure-vibrations">{vibrationControls}</div>
        <div className="structure-stage">{viewer}</div>
      </>}
    </article>
  )
}

export function ComparePanel({ model, route, start, size, structures, selectionOptions, activeIndex, phase, unit, decimals, mode,
  sources, abbreviateGroups, hydrate, activeId, visible, controlsHost, onMode, onSize, onToggleLink, onMove, onSelect,
  onActivate, onHover, onEdit, onReset }: Pick<StructureSource, 'hydrate' | 'abbreviateGroups'> & {
  model: Model; route: Route; start: number; size: 2 | 3; phase: Phase; unit: Unit; decimals: number; mode: Mode
  structures: { state: State; route?: Route }[]; selectionOptions?: SelectMenuOption[]; activeIndex: number
  sources: Map<string, SourceFile>; activeId: string | null; visible: boolean
  controlsHost: HTMLDivElement | null
  onMode: (m: Mode) => void
  onSize: (n: 2 | 3) => void
  onMove: (start: number) => void
  onToggleLink: () => void
  onSelect: (index: number, id: string) => void
  onActivate: (index: number, id: string) => void; onHover: (id: string | null) => void
  onEdit: (state: State, from: HTMLElement) => void; onReset: (id: string) => void
}) {
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null)
  const maximized = visible && opener !== null
  const linked = !selectionOptions
  const ids = structures.map(({ state }) => state.id)
  const selectedId = ids[activeIndex]
  const revealSelection = useCallback((scroller: HTMLDivElement | null) => {
    if (!scroller) return
    const observer = new ResizeObserver(() => {
      scroller.children[activeIndex]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    })
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [activeIndex, selectedId])
  const stopIndex = Math.min(route.ids.length - 1, start + (linked ? Math.floor(size / 2) : 0))
  const revealStop = useCallback((strip: HTMLOListElement | null) => {
    const scroller = strip?.parentElement
    const stop = strip?.children[stopIndex]
    if (!scroller || !stop) return
    const bounds = scroller.getBoundingClientRect(), item = stop.getBoundingClientRect()
    if (item.left < bounds.left || item.right > bounds.right) scroller.scrollLeft += item.left - bounds.left + (item.width - bounds.width) / 2
  }, [stopIndex, route.key])

  const last = Math.max(0, route.ids.length - (linked ? size : 1))
  const position = linked ? `${start + 1}–${start + ids.length}` : String(start + 1)
  const controls = (
    <>
      <div className="compare-count" role="group" aria-label="Structures shown">
        <ToolButton size="tool-sm" className="size-6" label="Compare two" aria-pressed={size === 2} onClick={() => onSize(2)}><Columns2 size={15} /></ToolButton>
        <ToolButton size="tool-sm" className="size-6" label="Compare three" aria-pressed={size === 3} onClick={() => onSize(3)}><Columns3 size={15} /></ToolButton>
      </div>
      <ToolButton size="tool-sm" className="size-6 aria-checked:bg-accent aria-checked:text-accent-foreground aria-checked:shadow-pressed"
        role="switch" aria-checked={linked} label="Link structure selection"
        hint={linked ? 'Unlink to choose each structure independently' : 'Link to follow adjacent structures'} onClick={onToggleLink}>
        {linked ? <Link2 size={15} /> : <Unlink2 size={15} />}
      </ToolButton>
      <div className="compare-step">
        <ToolButton size="tool-sm" className="size-6" label="Previous on route" disabled={start <= 0} onClick={() => onMove(start - 1)} data-dc-id="step-back"><ChevronLeft size={15} /></ToolButton>
        <span className="compare-position" aria-live="polite" title={`${position} / ${route.ids.length}`}>{position}<span> / {route.ids.length}</span></span>
        <ToolButton size="tool-sm" className="size-6" label="Next on route" disabled={start >= last} onClick={() => onMove(start + 1)} data-dc-id="step-forward"><ChevronRight size={15} /></ToolButton>
      </div>
    </>
  )
  const panel = (
    <section className="compare" aria-label="Structures" data-dc-id="compare" style={{ '--series': `var(--series-${route.series})` } as CSSProperties}>
      <div className="compare-cards" ref={maximized && !linked ? revealSelection : undefined} data-count={ids.length}>
        {structures.map(({ state, route: cardRoute }, index) => {
          return <StructureCard key={`${mode}:${index}:${state.id}`} state={state} file={sources.get(state.node.sourceFileId ?? '') ?? null} abbreviateGroups={abbreviateGroups} hydrate={hydrate} route={cardRoute} model={model} phase={phase} unit={unit}
            decimals={decimals} mode={maximized ? 'both' : mode} active={linked ? activeId === state.id : activeIndex === index} visible={visible} slot={index} selectionOptions={selectionOptions} onSelect={id => onSelect(index, id)} onActivate={() => onActivate(index, state.id)} onHover={onHover}
            onEdit={from => { setOpener(null); onEdit(state, opener ?? from) }} onReset={() => onReset(state.id)} />
        })}
      </div>
      <nav className="route-strip" aria-label={`${route.name} route`} data-dc-id="route-strip">
        <ol ref={revealStop}>
          {route.ids.map((id, i) => {
            const s = model.byId.get(id)!
            const inside = ids.includes(id)
            return <li key={`${i}:${id}`} data-index={i}>
              <button type="button" className="route-stop ui-control" data-inside={inside || undefined} data-branch={i >= route.start || undefined}
                aria-current={inside ? 'step' : undefined} style={{ '--series': `var(--series-${s.group})` } as CSSProperties}
                onClick={() => linked ? onMove(Math.max(0, Math.min(i - Math.floor((size - 1) / 2), last))) : onSelect(activeIndex, id)}>
                <span className="route-stop-name">{s.name}</span>
                <span className="route-stop-energy">{numberText(convert(s[phase], unit), decimals)}</span>
              </button>
            </li>
          })}
        </ol>
      </nav>
    </section>
  )
  return <>
    {controlsHost && createPortal(
      <div className="compare-bar" data-dc-id="compare-bar">
        <SegmentedControl
          label="Structure view"
          className="h-7 [&_button]:h-6 [&_button]:px-1 [&_button]:text-small"
          value={mode}
          onChange={onMode}
          options={[{ value: '2d', label: '2D' }, { value: '3d', label: '3D' }]}
        />
        {!maximized && controls}
        <ToolButton size="tool-sm" className="size-6" label="Maximize structure comparison" aria-haspopup="dialog" onClick={event => setOpener(event.currentTarget)}>
          <Maximize2 size={15} />
        </ToolButton>
      </div>, controlsHost,
    )}
    {maximized ? (
      <Dialog open onOpenChange={open => { if (!open) setOpener(null) }}>
        <DialogContent aria-describedby={undefined} returnFocusTo={opener}
          className="comparison-popup h-[calc(100dvh-2*var(--rxn-shell-inset))] max-h-none w-[calc(100vw-2*var(--rxn-shell-inset))] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden bg-card p-0"
          onOpenAutoFocus={event => { event.preventDefault(); (event.target as HTMLElement).focus() }}>
          <header className="compare-bar">
            <DialogTitle className="max-sm:sr-only">Structure comparison</DialogTitle>
            {controls}
            <ToolButton size="tool-sm" className="size-6" label="Restore structure panel" onClick={() => setOpener(null)}>
              <Minimize2 size={15} />
            </ToolButton>
          </header>
          {panel}
        </DialogContent>
      </Dialog>
    ) : panel}
  </>
}
