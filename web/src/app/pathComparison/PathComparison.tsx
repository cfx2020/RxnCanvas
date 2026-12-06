import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, GitCompareArrows, PencilLine, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger, MenuShortcut, PositionedMenu, PositionedMenuItem, PositionedMenuSeparator } from '@/components/ui/dropdown-menu'
import { SectionLabel } from '@/components/ui/section-label'
import { ToolbarDivider } from '@/components/ui/toolbar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createCanvasAnnotationId, isEditablePasteTarget } from '../canvasAnnotations'
import type { AnnotationContextMenuRequest } from '../CanvasAnnotationView'
import type { CanvasTool } from '../CanvasWorkspace'
import { appendCanvasEditHistory, redoCanvasEditHistory, undoCanvasEditHistory, type CanvasEditHistory } from '../canvasEditHistory'
import { defaultEnergyDecimalPlaces, type EnergyDisplayOptions, type EnergyTableRow } from '../energyDisplay'
import { NodeInspector, sourceFileForNode, sourceFilesForNode, type ComparisonRightTab } from '../InspectorPanels'
import { cloneCanvasAnnotations } from '../projectWorkspace'
import type { CanvasAnnotation, CanvasTextAnnotation, FlowEdge, FlowNode, Point, SourceFile } from '@/domain/projectPackages'
import type { SourceParseResult } from '@/domain/sourceParseTypes'
import { CompareControlsBar, ComparePanel, type Mode } from './ComparePanel'
import { EnergyMap } from './EnergyMap'
import { buildComparisonModel, clampStart, convert, numberText, quantity, routeMaxBarrier, unitLabel, windowAround, type Model, type Phase, type Route, type Unit } from './model'
import './comparison.css'

type ComparisonSettings = {
  routeKey: string | null
  start: number | null
  size: 2 | 3
  mode: Mode
}

type ComparisonAnnotationSnapshot = {
  annotations: CanvasAnnotation[]
  selectedAnnotationId: string | null
}

export type ComparisonToolbarState = {
  canUndo: boolean
  canRedo: boolean
  editable: boolean
}

export type ComparisonToolbarActions = {
  undo: () => void
  redo: () => void
  plotCenter: () => Point
  /** Appends annotations that were read from files elsewhere; keeps this view's own undo history. */
  appendImages: (images: CanvasAnnotation[]) => boolean
}

function cloneAnnotationSnapshot(snapshot: ComparisonAnnotationSnapshot): ComparisonAnnotationSnapshot {
  return {
    annotations: cloneCanvasAnnotations(snapshot.annotations),
    selectedAnnotationId: snapshot.selectedAnnotationId,
  }
}

function RouteMenu({ model, phase, unit, decimals, route, onPick, onPreview }: {
  model: Model; phase: Phase; unit: Unit; decimals: number; route: Route; onPick: (route: Route) => void; onPreview: (route: Route | null) => void
}) {
  const columns = 'col-span-full grid grid-cols-subgrid items-center gap-x-2.5'
  const value = (energy: number) => numberText(convert(energy, unit), decimals)
  const swatch = (r: Route) => <i className="route-swatch" style={{ '--series': `var(--series-${r.series})` } as CSSProperties} aria-hidden="true" />
  return <DropdownMenu onOpenChange={open => { if (!open) onPreview(null) }}>
    <DropdownMenuTrigger asChild><Button variant="select" size="tool" className="route-trigger gap-2 px-2.5" aria-label={`Route: ${route.name}`}>
      {swatch(route)}<span className="text-ui font-medium">{route.name}</span><ChevronDown data-chevron size={13} strokeWidth={2.2} />
    </Button></DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="comparison-popup grid w-max min-w-[min(20rem,calc(100vw-16px))] max-w-[min(26rem,calc(100vw-16px))] grid-cols-[max-content_minmax(0,1fr)_max-content_max-content_max-content] gap-x-2.5" aria-label="Routes">
      <div className={`route-menu-head ${columns}`}><SectionLabel>Route</SectionLabel><SectionLabel>{quantity(phase)}‡ max</SectionLabel><SectionLabel>End</SectionLabel></div>
      <DropdownMenuGroup className="col-span-full grid grid-cols-subgrid">{model.routes.map(item => {
        const barrier = routeMaxBarrier(item, model.byId, phase)
        return <DropdownMenuItem key={item.key} className={`route-menu-item ${columns}`} data-current={item === route || undefined}
          title={item.ids.map(id => model.byId.get(id)!.name).join(' → ')} onFocus={() => onPreview(item)} onPointerEnter={() => onPreview(item)} onSelect={() => onPick(item)}>
          {swatch(item)}<span className="route-menu-name">{item.name}</span><span className="route-menu-value">{barrier ? value(barrier.value) : '—'}</span>
          <span className="route-menu-value is-muted">{value(model.byId.get(item.ids.at(-1)!)![phase])}</span>{item === route && <Check size={14} className="text-primary" aria-label="Current" />}
        </DropdownMenuItem>
      })}</DropdownMenuGroup>
      {model.limited && <span className="col-span-full px-2.5 py-1 text-small text-muted-foreground">Showing the first {model.routes.length} routes</span>}
    </DropdownMenuContent>
  </DropdownMenu>
}

function ComparisonRoutesPane({
  model,
  route,
  phase,
  unit,
  decimals,
  onPick,
  onPreview,
}: {
  model: Model
  route: Route
  phase: Phase
  unit: Unit
  decimals: number
  onPick: (route: Route) => void
  onPreview: (route: Route | null) => void
}) {
  const value = (energy: number) => numberText(convert(energy, unit), decimals)
  return (
    <section className="comparison-routes-pane" aria-label="Comparison routes">
      <div className="comparison-routes-head">
        <SectionLabel>Route ({model.routes.length})</SectionLabel>
        <SectionLabel>{quantity(phase)}‡ max</SectionLabel>
        <SectionLabel>End ({unitLabel(unit)})</SectionLabel>
      </div>
      <div className="comparison-routes-list" role="list">
        {model.routes.map((item) => {
          const barrier = routeMaxBarrier(item, model.byId, phase)
          const active = item.key === route.key
          const endEnergy = model.byId.get(item.ids.at(-1)!)![phase]
          return (
            <button
              key={item.key}
              type="button"
              role="listitem"
              className={`ui-control comparison-route-row${active ? ' is-current' : ''}`}
              aria-current={active ? 'true' : undefined}
              title={item.ids.map((id) => model.byId.get(id)!.name).join(' → ')}
              onPointerEnter={() => onPreview(item)}
              onPointerLeave={() => onPreview(null)}
              onFocus={() => onPreview(item)}
              onBlur={() => onPreview(null)}
              onClick={() => onPick(item)}
            >
              <span className="comparison-route-main">
                <i className="route-swatch" style={{ '--series': `var(--series-${item.series})` } as CSSProperties} aria-hidden="true" />
                <span className="comparison-route-name">{item.name}</span>
                <span className="comparison-route-steps">{item.ids.length}</span>
              </span>
              <span className="comparison-route-value">{barrier ? value(barrier.value) : '—'}</span>
              <span className="comparison-route-value is-muted">{value(endEnergy)}</span>
            </button>
          )
        })}
      </div>
      {model.limited ? (
        <p className="comparison-routes-note">Showing the first {model.routes.length} routes</p>
      ) : null}
    </section>
  )
}

export type ComparisonPresentation = {
  settings?: ComparisonSettings
  map?: { k: number; tx: number; ty: number }
  selectedAnnotationId?: string | null
  history?: CanvasEditHistory<ComparisonAnnotationSnapshot>
}

export default function PathComparison({
  nodes,
  edges,
  files,
  rows = [],
  energy,
  abbreviateGroups,
  showStructures,
  rightTab = 'structure',
  presentation,
  hydrate,
  tool,
  annotations,
  onAnnotationsChange,
  toolbarExtraHost,
  controlsHost = null,
  sidebarHost = null,
  actionsRef,
  onToolbarStateChange,
  onHasRouteChange,
  onReviewCandidates,
  onOpenSourceFile,
  onEdit,
  onReset,
}: {
  nodes: FlowNode[]; edges: FlowEdge[]; files: SourceFile[]; rows?: EnergyTableRow[]; energy: EnergyDisplayOptions; abbreviateGroups: boolean
  showStructures: boolean; rightTab?: ComparisonRightTab; presentation: RefObject<ComparisonPresentation>; hydrate: (file: SourceFile) => Promise<SourceParseResult | null>
  tool: CanvasTool
  annotations: CanvasAnnotation[]
  onAnnotationsChange: Dispatch<SetStateAction<CanvasAnnotation[]>>
  toolbarExtraHost: HTMLSpanElement | null
  controlsHost?: HTMLDivElement | null
  sidebarHost?: HTMLDivElement | null
  actionsRef: RefObject<ComparisonToolbarActions | null>
  onToolbarStateChange: (state: ComparisonToolbarState) => void
  onHasRouteChange?: (hasRoute: boolean) => void
  onReviewCandidates?: (fileId: string) => void
  onOpenSourceFile?: (fileId: string) => void | Promise<void>
  onEdit: (id: string, from: HTMLElement) => void; onReset: (id: string) => void
}) {
  const [view, setView] = useState<ComparisonSettings>(() => presentation.current.settings ?? {
    routeKey: null, start: null, size: 3, mode: '2d',
  })
  const [draftTextAnnotation, setDraftTextAnnotation] = useState<CanvasTextAnnotation | null>(null)
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(() => presentation.current.selectedAnnotationId ?? null)
  const [editingAnnotationId, setEditingAnnotationId] = useState<string | null>(null)
  const [history, setHistory] = useState<CanvasEditHistory<ComparisonAnnotationSnapshot>>(() => (
    presentation.current.history
      ? {
          past: presentation.current.history.past.map(cloneAnnotationSnapshot),
          future: presentation.current.history.future.map(cloneAnnotationSnapshot),
        }
      : { past: [], future: [] }
  ))
  const [contextMenu, setContextMenu] = useState<AnnotationContextMenuRequest | null>(null)
  const plotCenterRef = useRef<(() => Point) | null>(null)
  const latestStateRef = useRef({ annotations, draftTextAnnotation, selectedAnnotationId, history })
  latestStateRef.current = { annotations, draftTextAnnotation, selectedAnnotationId, history }

  const visibleAnnotations = useMemo(
    () => (draftTextAnnotation ? [...annotations, draftTextAnnotation] : annotations),
    [annotations, draftTextAnnotation],
  )

  const model = useMemo(() => buildComparisonModel(nodes, edges), [nodes, edges])
  const sources = useMemo(() => new Map(files.map(file => [file.id, file])), [files])
  const route = model.routes.find(item => item.key === view.routeKey) ?? model.routes[0]
  const pickedCard = useRef<string | null>(null)
  const [preview, setPreview] = useState<Route | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [keepSidebarMounted, setKeepSidebarMounted] = useState(showStructures)
  const shouldRenderSidebar = showStructures || keepSidebarMounted

  useEffect(() => {
    onHasRouteChange?.(Boolean(route))
  }, [onHasRouteChange, route])

  useEffect(() => {
    if (showStructures) {
      setKeepSidebarMounted(true)
      return
    }
    if (!keepSidebarMounted) return
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setKeepSidebarMounted(false)
      return
    }
    const slot = sidebarHost?.closest<HTMLElement>('.sidebar-slot-right') ?? null
    const aside = sidebarHost?.closest<HTMLElement>('.inspector-panel') ?? null
    let finished = false
    const finishExit = () => {
      if (finished) return
      finished = true
      setKeepSidebarMounted(false)
    }
    const onSlotTransitionEnd = (event: TransitionEvent) => {
      if (event.target === slot && event.propertyName === 'width') finishExit()
    }
    const onAsideTransitionEnd = (event: TransitionEvent) => {
      if (event.target === aside && event.propertyName === 'transform') finishExit()
    }
    slot?.addEventListener('transitionend', onSlotTransitionEnd)
    aside?.addEventListener('transitionend', onAsideTransitionEnd)
    const timer = window.setTimeout(finishExit, 260)
    return () => {
      finished = true
      slot?.removeEventListener('transitionend', onSlotTransitionEnd)
      aside?.removeEventListener('transitionend', onAsideTransitionEnd)
      window.clearTimeout(timer)
    }
  }, [keepSidebarMounted, showStructures, sidebarHost])

  useLayoutEffect(() => { presentation.current.settings = view }, [presentation, view])
  useLayoutEffect(() => {
    presentation.current.selectedAnnotationId = selectedAnnotationId
    presentation.current.history = {
      past: history.past.map(cloneAnnotationSnapshot),
      future: history.future.map(cloneAnnotationSnapshot),
    }
  }, [history, presentation, selectedAnnotationId])

  const pushHistory = useCallback((snapshot?: ComparisonAnnotationSnapshot) => {
    const entry = cloneAnnotationSnapshot(snapshot ?? {
      annotations: latestStateRef.current.annotations,
      selectedAnnotationId: latestStateRef.current.selectedAnnotationId,
    })
    setHistory(current => ({
      past: appendCanvasEditHistory(current.past, entry),
      future: [],
    }))
  }, [])

  const undo = useCallback(() => {
    setDraftTextAnnotation(null)
    setEditingAnnotationId(null)
    setContextMenu(null)
    const { history: currentHistory, annotations: currentAnnotations, selectedAnnotationId: currentSelected } = latestStateRef.current
    const transition = undoCanvasEditHistory(currentHistory, cloneAnnotationSnapshot({
      annotations: currentAnnotations,
      selectedAnnotationId: currentSelected,
    }))
    if (!transition) return
    setHistory({ past: transition.past, future: transition.future })
    onAnnotationsChange(cloneCanvasAnnotations(transition.snapshot.annotations))
    setSelectedAnnotationId(transition.snapshot.selectedAnnotationId)
  }, [onAnnotationsChange])

  const redo = useCallback(() => {
    setDraftTextAnnotation(null)
    setEditingAnnotationId(null)
    setContextMenu(null)
    const { history: currentHistory, annotations: currentAnnotations, selectedAnnotationId: currentSelected } = latestStateRef.current
    const transition = redoCanvasEditHistory(currentHistory, cloneAnnotationSnapshot({
      annotations: currentAnnotations,
      selectedAnnotationId: currentSelected,
    }))
    if (!transition) return
    setHistory({ past: transition.past, future: transition.future })
    onAnnotationsChange(cloneCanvasAnnotations(transition.snapshot.annotations))
    setSelectedAnnotationId(transition.snapshot.selectedAnnotationId)
  }, [onAnnotationsChange])

  const createTextAnnotation = useCallback((position: Point) => {
    const id = createCanvasAnnotationId('cmp-text')
    setDraftTextAnnotation({ id, type: 'text', position, text: '' })
    setSelectedAnnotationId(id)
    setEditingAnnotationId(id)
  }, [])

  const updateTextAnnotation = useCallback((annotationId: string, text: string) => {
    const nextText = text.trim()
    const draft = latestStateRef.current.draftTextAnnotation
    if (draft && draft.id === annotationId) {
      setDraftTextAnnotation(null)
      setEditingAnnotationId(current => current === annotationId ? null : current)
      if (!nextText) {
        setSelectedAnnotationId(current => current === annotationId ? null : current)
        return
      }
      pushHistory()
      onAnnotationsChange(current => [...current, { ...draft, text: nextText }])
      setSelectedAnnotationId(annotationId)
      return
    }
    const existing = latestStateRef.current.annotations.find(item => item.id === annotationId && item.type === 'text')
    if (existing && existing.type === 'text' && existing.text !== nextText) {
      pushHistory()
    }
    onAnnotationsChange(current => current.map(item => (
      item.id === annotationId && item.type === 'text'
        ? { ...item, text: nextText }
        : item
    )))
    setEditingAnnotationId(current => current === annotationId ? null : current)
  }, [onAnnotationsChange, pushHistory])

  const deleteAnnotation = useCallback((annotationId: string) => {
    const draft = latestStateRef.current.draftTextAnnotation
    if (draft && draft.id === annotationId) {
      setDraftTextAnnotation(null)
    } else if (latestStateRef.current.annotations.some(item => item.id === annotationId)) {
      pushHistory()
      onAnnotationsChange(current => current.filter(item => item.id !== annotationId))
    }
    setSelectedAnnotationId(current => current === annotationId ? null : current)
    setEditingAnnotationId(current => current === annotationId ? null : current)
    setContextMenu(current => current?.annotationId === annotationId ? null : current)
  }, [onAnnotationsChange, pushHistory])

  const beginMoveAnnotation = useCallback(() => {
    pushHistory()
  }, [pushHistory])

  const moveAnnotation = useCallback((annotationId: string, position: Point) => {
    onAnnotationsChange(current => current.map(item => (
      item.id === annotationId ? { ...item, position } : item
    )))
  }, [onAnnotationsChange])

  const appendImages = useCallback((images: CanvasAnnotation[]) => {
    if (images.length === 0) return false
    pushHistory()
    onAnnotationsChange(current => [...current, ...images])
    setSelectedAnnotationId(images.at(-1)?.id ?? null)
    return true
  }, [onAnnotationsChange, pushHistory])

  useLayoutEffect(() => {
    actionsRef.current = { undo, redo, appendImages, plotCenter: () => plotCenterRef.current?.() ?? { x: 320, y: 220 } }
    return () => { actionsRef.current = null }
  }, [actionsRef, appendImages, redo, undo])

  useEffect(() => {
    onToolbarStateChange({
      canUndo: history.past.length > 0,
      canRedo: history.future.length > 0,
      editable: Boolean(route),
    })
  }, [history.future.length, history.past.length, onToolbarStateChange, route])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isEditablePasteTarget(event.target)) return
      if (document.querySelector('[aria-modal="true"]')) return
      const key = event.key.toLowerCase()
      if ((event.metaKey || event.ctrlKey) && !event.altKey) {
        if (key === 'z' && !event.shiftKey) {
          event.preventDefault()
          undo()
          return
        }
        if ((key === 'z' && event.shiftKey) || (key === 'y' && event.ctrlKey)) {
          event.preventDefault()
          redo()
          return
        }
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedAnnotationId && !editingAnnotationId) {
        event.preventDefault()
        deleteAnnotation(selectedAnnotationId)
        return
      }
      if (event.key === 'Escape') {
        setContextMenu(null)
        setSelectedAnnotationId(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [deleteAnnotation, editingAnnotationId, redo, selectedAnnotationId, undo])

  useLayoutEffect(() => {
    const id = pickedCard.current
    pickedCard.current = null
    if (!id) return
    const cards = sidebarHost?.querySelector<HTMLElement>('.compare-cards')
    if (!cards || cards.scrollWidth <= cards.clientWidth) return
    const card = Array.from(cards.children).find(child => child.getAttribute('data-node') === id)
    if (card) cards.scrollLeft += card.getBoundingClientRect().left - cards.getBoundingClientRect().left
  }, [sidebarHost, view])

  let content
  let routeMenuPortal: React.ReactNode = null
  let controlsPortal: React.ReactNode = null
  let sidebarPortal: React.ReactNode = null
  if (!route) {
    content = <EmptyState className="comparison-empty" icon={GitCompareArrows} title="No path states on this canvas" />
  } else {
    const { size, mode } = view
    const { energySource: phase, outputUnit: unit, decimalPlaces: decimals = defaultEnergyDecimalPlaces(unit) } = energy
    const initialStart = (r: Route) => windowAround(Math.max(r.start, r.ids.findIndex((id, i) => i >= r.start && model.byId.get(id)!.ts)), size, r.ids.length)
    const start = clampStart(view.routeKey === route.key && view.start !== null ? view.start : initialStart(route), size, route.ids.length)
    const windowIds = route.ids.slice(start, start + size)
    const change = (patch: Partial<ComparisonSettings>) => setView(current => ({ ...current, routeKey: route.key, start, ...patch }))
    const choose = (r: Route, id?: string) => {
      pickedCard.current = id ?? null
      change({ routeKey: r.key, start: id ? windowAround(r.ids.indexOf(id), size, r.ids.length) : initialStart(r) })
      setPreview(null); setFocus(id ?? null)
    }
    const move = (index: number) => change({ start: clampStart(index, size, route.ids.length) })
    const findRoute = (from: string, to?: string) => {
      const matches = (r: Route) => to === undefined ? r.ids.includes(from) : r.ids.some((id, i) => id === from && r.ids[i + 1] === to)
      return matches(route) ? route : model.routes.find(matches)
    }
    if (toolbarExtraHost) {
      routeMenuPortal = createPortal(
        <>
          <ToolbarDivider />
          <RouteMenu model={model} route={route} phase={phase} unit={unit} decimals={decimals} onPick={choose} onPreview={setPreview} />
        </>,
        toolbarExtraHost,
      )
    }
    if (shouldRenderSidebar && controlsHost && rightTab === 'structure') {
      controlsPortal = createPortal(
        <CompareControlsBar
          mode={mode}
          size={size}
          start={start}
          shownCount={windowIds.length}
          totalCount={route.ids.length}
          onMode={nextMode => change({ mode: nextMode })}
          onSize={n => change({ size: n === 2 ? 2 : 3, start: clampStart(start, n, route.ids.length) })}
          onMove={move}
        />,
        controlsHost,
      )
    }
    if (shouldRenderSidebar && sidebarHost) {
      const inspectedId = hover ?? focus ?? windowIds[0] ?? null
      const inspectedNode = inspectedId ? model.byId.get(inspectedId)?.node ?? null : null
      const inspectedRow = inspectedNode ? rows.find((item) => item.nodeId === inspectedNode.id) ?? null : null
      sidebarPortal = createPortal(
        rightTab === 'structure' ? (
          <div className="right-sidebar-pane flex h-full min-h-0 flex-1 flex-col" key="cmp-structure">
            <ComparePanel
              model={model}
              route={route}
              start={start}
              size={size}
              phase={phase}
              unit={unit}
              decimals={decimals}
              mode={mode}
              sources={sources}
              abbreviateGroups={abbreviateGroups}
              hydrate={hydrate}
              activeId={hover ?? focus}
              visible={showStructures}
              onMove={move}
              onActivate={setFocus}
              onHover={setHover}
              onEdit={(state, from) => onEdit(state.id, from)}
              onReset={onReset}
            />
          </div>
        ) : rightTab === 'node' ? (
          <div className="comparison-details-pane right-sidebar-pane" key="cmp-node">
            <NodeInspector
              node={inspectedNode}
              row={inspectedRow}
              file={inspectedNode ? sourceFileForNode(inspectedNode, files) : null}
              sourceFiles={inspectedNode ? sourceFilesForNode(inspectedNode, files) : []}
              energyDisplayOptions={energy}
              includeSource
              onReviewCandidates={(fileId) => onReviewCandidates?.(fileId)}
              onOpenSourceFile={(fileId) => onOpenSourceFile?.(fileId)}
            />
          </div>
        ) : (
          <div className="right-sidebar-pane" key="cmp-router">
            <ComparisonRoutesPane
              model={model}
              route={route}
              phase={phase}
              unit={unit}
              decimals={decimals}
              onPick={choose}
              onPreview={setPreview}
            />
          </div>
        ),
        sidebarHost,
      )
    }
    content = <div className="studio-body">
      <EnergyMap model={model} phase={phase} unit={unit} decimals={decimals} route={route} previewRoute={preview && model.routes.includes(preview) ? preview : null}
        windowIds={windowIds} focusId={hover ?? focus} presentation={presentation}
        tool={tool}
        annotations={visibleAnnotations}
        selectedAnnotationId={selectedAnnotationId}
        editingAnnotationId={editingAnnotationId}
        plotCenterRef={plotCenterRef}
        onPickState={id => { const r = findRoute(id); if (r) choose(r, id) }} onPickEdge={e => { const r = findRoute(e.from, e.to); if (r) choose(r, e.to) }}
        onPreview={target => setPreview(!target ? null : ('edge' in target ? findRoute(target.edge.from, target.edge.to) : findRoute(target.state)) ?? null)}
        onStep={d => move(start + d)} onCycleRoute={d => choose(model.routes[(model.routes.indexOf(route) + d + model.routes.length) % model.routes.length])}
        onClearFocus={() => setFocus(null)}
        onSelectAnnotation={setSelectedAnnotationId}
        onCreateTextAnnotation={createTextAnnotation}
        onBeginEditAnnotation={setEditingAnnotationId}
        onBeginMoveAnnotation={beginMoveAnnotation}
        onMoveAnnotation={moveAnnotation}
        onUpdateTextAnnotation={updateTextAnnotation}
        onDeleteAnnotation={deleteAnnotation}
        onOpenAnnotationContextMenu={setContextMenu}
      />
    </div>
  }
  return <TooltipProvider delayDuration={300} disableHoverableContent>
    {routeMenuPortal}
    {controlsPortal}
    {sidebarPortal}
    <div className="comparison-panel">
      {content}
      {contextMenu ? (() => {
        const targetAnnotation = visibleAnnotations.find(item => item.id === contextMenu.annotationId) ?? null
        return (
          <PositionedMenu
            x={contextMenu.x}
            y={contextMenu.y}
            onClose={() => setContextMenu(null)}
            label="Comparison annotation context menu"
          >
            {targetAnnotation?.type === 'text' ? (
              <>
                <PositionedMenuItem onSelect={() => { setContextMenu(null); setEditingAnnotationId(targetAnnotation.id) }}>
                  <PencilLine size={14} aria-hidden="true" />
                  <span>Edit text</span>
                </PositionedMenuItem>
                <PositionedMenuSeparator />
              </>
            ) : null}
            <PositionedMenuItem destructive aria-keyshortcuts="Delete Backspace" onSelect={() => deleteAnnotation(contextMenu.annotationId)}>
              <Trash2 size={14} aria-hidden="true" />
              <span>Delete</span>
              <MenuShortcut className="text-destructive/75">{typeof window !== 'undefined' && (window.rxncanvasDesktop?.platform ? window.rxncanvasDesktop.platform === 'darwin' : /Mac|iPhone|iPad|iPod/.test(window.navigator.platform)) ? '⌫' : 'Del'}</MenuShortcut>
            </PositionedMenuItem>
          </PositionedMenu>
        )
      })() : null}
    </div>
  </TooltipProvider>
}
