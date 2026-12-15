import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { ZoomControls } from '@/app/ZoomControls'
import { CanvasAnnotationView, type AnnotationContextMenuRequest } from '@/app/CanvasAnnotationView'
import type { CanvasTool } from '@/app/CanvasWorkspace'
import type { CanvasAnnotation, Point } from '@/domain/projectPackages'
import { barrierOf, convert, numberText, quantity, tickStep, unitLabel, type Edge, type Model, type Phase, type Route, type State, type Unit } from './model'
import { EmptyState } from '@/components/ui/empty'
import { ChartNoAxesCombined } from 'lucide-react'
import { LevelChoices } from './LevelChoices'
import { layoutLevelGroups, overlaps, placeBarrierValue, type Box, type LevelGroup } from './levelLayout'
type View = { k: number; tx: number; ty: number }

const minK = 1, maxK = 6
const charWidth = { energy: 6.9, routeEnergy: 7.9, name: 6.1, routeName: 6.8, barrier: 6.2 }

function useElementSize() {
  const ref = useRef<HTMLDivElement>(null)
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

export function EnergyMap({
  model,
  phase,
  unit,
  decimals: digits,
  route,
  previewRoute,
  windowIds,
  focusId,
  presentation,
  tool = 'pan',
  annotations = [],
  selectedAnnotationId = null,
  editingAnnotationId = null,
  plotCenterRef,
  onPickState,
  onPickEdge,
  onPreview,
  onStep,
  onCycleRoute,
  onClearFocus,
  onSelectAnnotation,
  onCreateTextAnnotation,
  onBeginEditAnnotation,
  onBeginMoveAnnotation,
  onMoveAnnotation,
  onUpdateTextAnnotation,
  onDeleteAnnotation,
  onOpenAnnotationContextMenu,
}: {
  model: Model
  phase: Phase
  unit: Unit
  decimals: number
  route: Route
  previewRoute: Route | null
  windowIds: string[]
  focusId: string | null
  presentation: RefObject<{ map?: View }>
  tool?: CanvasTool
  annotations?: CanvasAnnotation[]
  selectedAnnotationId?: string | null
  editingAnnotationId?: string | null
  plotCenterRef?: RefObject<(() => Point) | null>
  onPickState: (id: string) => void
  onPickEdge: (edge: Edge) => void
  onPreview: (target: { edge: Edge } | { state: string } | null) => void
  onStep: (delta: number) => void
  onCycleRoute: (delta: number) => void
  onClearFocus?: () => void
  onSelectAnnotation?: (annotationId: string | null) => void
  onCreateTextAnnotation?: (position: Point) => void
  onBeginEditAnnotation?: (annotationId: string) => void
  onBeginMoveAnnotation?: (annotationId: string) => void
  onMoveAnnotation?: (annotationId: string, position: Point) => void
  onUpdateTextAnnotation?: (annotationId: string, text: string) => void
  onDeleteAnnotation?: (annotationId: string) => void
  onOpenAnnotationContextMenu?: (request: AnnotationContextMenuRequest) => void
}) {
  const [host, size] = useElementSize()
  const [view, setView] = useState<View>(() => presentation.current.map ?? { k: 1, tx: 0, ty: 0 })
  useLayoutEffect(() => { presentation.current.map = view }, [presentation, view])
  useLayoutEffect(() => {
    if (!plotCenterRef) return
    plotCenterRef.current = () => {
      const width = size.width || host.current?.clientWidth || 640
      const height = size.height || host.current?.clientHeight || 420
      const safeK = view.k > 0 ? view.k : 1
      return {
        x: (width / 2 - view.tx) / safeK,
        y: (height / 2 - view.ty) / safeK,
      }
    }
    return () => { plotCenterRef.current = null }
  }, [host, plotCenterRef, size.height, size.width, view.k, view.tx, view.ty])
  const [hover, setHover] = useState<string | null>(null)
  const [openGroup, setOpenGroup] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null)
  const states = useMemo(() => model.states.filter(state => Number.isFinite(state[phase])), [model, phase])
  const edges = useMemo(() => model.edges.filter(edge => Number.isFinite(model.byId.get(edge.from)?.[phase]) && Number.isFinite(model.byId.get(edge.to)?.[phase])), [model, phase])
  const q = quantity(phase)
  const compact = size.width > 0 && size.width < 560
  const pad = compact ? { left: 52, right: 14, top: 72, bottom: 70 } : { left: 60, right: 28, top: 78, bottom: 74 }

  const inner = { x0: pad.left, x1: Math.max(pad.left + 1, size.width - pad.right), y0: pad.top, y1: Math.max(pad.top + 1, size.height - pad.bottom) }
  const xs = states.map((s) => s.x), es = states.map((s) => convert(s[phase], unit))
  const xMin = Math.min(0, ...xs), xMax = Math.max(1, ...xs)
  const inset = compact ? 30 : 36 // room for the first and last names inside the clip
  const eMin = es.length ? Math.min(...es) : 0, eMax = es.length ? Math.max(...es) : 0
  const ePad = (eMax - eMin) * 0.04 || convert(1, unit)
  const baseX = (x: number) => inner.x0 + inset + ((x - xMin) / (xMax - xMin)) * (inner.x1 - inner.x0 - 2 * inset)
  const baseY = (e: number) => inner.y0 + ((eMax + ePad - e) / (eMax - eMin + 2 * ePad)) * (inner.y1 - inner.y0)
  const X = (x: number) => baseX(x) * view.k + view.tx
  const Y = (e: number) => baseY(e) * view.k + view.ty
  const ppx = ((inner.x1 - inner.x0 - 2 * inset) / (xMax - xMin)) * view.k
  const hw = Math.max(11, Math.min(26, ppx * 0.34))
  const clip = { x0: inner.x0 - 6, x1: Math.min(size.width, inner.x1 + 20), y0: inner.y0 - 40, y1: Math.min(size.height, inner.y1 + 30) }
  const levelGroups = useMemo(() => layoutLevelGroups(states.map(s => ({ id: s.id, x: X(s.x), y: Y(convert(s[phase], unit)) })), hw, clip),
    // All projection parameters come from the selected data, viewport and plot size.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [states, phase, unit, view, size])
  const clearPreview = useEffectEvent(() => onPreview(null))
  useEffect(() => { setOpenGroup(null); setHover(null); clearPreview() }, [levelGroups, route])

  const clampView = (v: View): View => {
    const k = Math.max(minK, Math.min(maxK, v.k))
    const clampT = (t: number, lo: number, hi: number) => Math.min(lo - lo * k, Math.max(hi - hi * k, t))
    return { k, tx: clampT(v.tx, inner.x0, inner.x1), ty: clampT(v.ty, inner.y0, inner.y1) }
  }
  const zoomAt = (factor: number, px = (inner.x0 + inner.x1) / 2, py = (inner.y0 + inner.y1) / 2) =>
    setView((v) => {
      const k = Math.max(minK, Math.min(maxK, v.k * factor))
      return clampView({ k, tx: px - ((px - v.tx) * k) / v.k, ty: py - ((py - v.ty) * k) / v.k })
    })

  const focusWindow = (k: number) => {
    const w = windowIds.map((id) => model.byId.get(id)!).filter(state => Number.isFinite(state[phase]))
    if (!w.length) return
    const bx = w.map((st) => baseX(st.x)), by = w.map((st) => baseY(convert(st[phase], unit)))
    const cx = (Math.min(...bx) + Math.max(...bx)) / 2, cy = (Math.min(...by) + Math.max(...by)) / 2
    setView(clampView({ k, tx: (inner.x0 + inner.x1) / 2 - cx * k, ty: (inner.y0 + inner.y1) / 2 - cy * k }))
  }
  const windowKey = JSON.stringify([phase, ...windowIds])
  const previousWindow = useRef(windowKey)
  // Follow a new structure window without recentering the saved viewport on mount.
  useEffect(() => {
    if (previousWindow.current === windowKey) return
    previousWindow.current = windowKey
    if (view.k === 1 || !windowIds.length) return
    const w = windowIds.map((id) => model.byId.get(id)!).filter(state => Number.isFinite(state[phase]))
    if (!w.length) return
    const wx = w.map((st) => X(st.x)), wy = w.map((st) => Y(convert(st[phase], unit)))
    const inside = Math.min(...wx) - hw >= inner.x0 && Math.max(...wx) + hw <= inner.x1 && Math.min(...wy) - 20 >= inner.y0 && Math.max(...wy) + 20 <= inner.y1
    if (!inside) focusWindow(view.k)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowKey])

  useEffect(() => {
    const el = host.current!
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const r = el.getBoundingClientRect()
      zoomAt(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0018)), event.clientX - r.left, event.clientY - r.top)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })

  const shown = previewRoute ?? route
  const onRoute = useMemo(() => new Set(route.ids), [route])
  const inPreview = useMemo(() => new Set(previewRoute?.ids ?? []), [previewRoute])
  const inWindow = useMemo(() => new Set(windowIds), [windowIds])
  const routeSteps = useMemo(() => new Set(route.ids.slice(1).map((id, i) => `${route.ids[i]}>${id}`)), [route])
  const previewSteps = useMemo(() => new Set((previewRoute?.ids ?? []).slice(1).map((id, i) => `${previewRoute!.ids[i]}>${id}`)), [previewRoute])
  const paths = useMemo(() => edges.map(edge => {
    const a = model.byId.get(edge.from)!, b = model.byId.get(edge.to)!
    const key = `${edge.from}>${edge.to}`
    return {
      edge, main: routeSteps.has(key), preview: previewSteps.has(key),
      x1: X(a.x) + hw, y1: Y(convert(a[phase], unit)), x2: X(b.x) - hw, y2: Y(convert(b[phase], unit)),
    }
  }).sort((a, b) => Number(a.main) - Number(b.main)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [edges, model, phase, unit, view, size, routeSteps, previewSteps])

  // Place the hovered state first, then the window, selected route and preview.
  const { labels, brackets } = useMemo(() => {
    const labels: { state: State; energy?: Box; name?: Box; barrier?: { box: Box; text: string } }[] = []
    const brackets: { state: State; xr: number; yr: number; xt: number; yt: number; text: string; box: Box }[] = []
    if (!size.width) return { labels, brackets }
    const rank = (s: State) => (s.id === hover ? 0 : inWindow.has(s.id) ? 1 : onRoute.has(s.id) ? 2 : inPreview.has(s.id) ? 3 : 4)
    const placed: Box[] = levelGroups.flatMap(g => g.marker && !g.hideMarker ? [g.marker] : [])
    const levels = levelGroups.flatMap(group => group.levels.map(({ x, y }) => ({ x0: x - hw, x1: x + hw, y0: y - 19, y1: y + 19 })))
    function placeLevelLabel(x: number, width: number, y0: number, y1: number, active: boolean) {
      // A crowded active level can anchor either end of its label to the plateau.
      const centers = active ? [x, x - width / 2, x + width / 2] : [x]
      for (const center of centers) {
        const box = { x0: center - width / 2, x1: center + width / 2, y0, y1 }
        if (box.x0 < inner.x0 - 6 || box.x1 > inner.x1 + 20 || box.y0 < pad.top - 10 || overlaps(box, placed)) continue
        placed.push(box)
        return box
      }
    }
    for (const s of [...states].sort((a, b) => rank(a) - rank(b) || Number(b.ts) - Number(a.ts))) {
      const energy = convert(s[phase], unit)
      const x = X(s.x), y = Y(energy)
      const visible = x >= inner.x0 - 40 && x <= inner.x1 + 40 && y >= inner.y0 - 30 && y <= inner.y1 + 30
      const showArrow = s.ts && inWindow.has(s.id)
      if (!visible && !showArrow) continue
      const main = onRoute.has(s.id)
      const item: (typeof labels)[number] = { state: s }
      if (visible) {
        const active = main || s.id === hover
        const ew = numberText(energy, digits).length * (main ? charWidth.routeEnergy : charWidth.energy) + 6
        const nw = s.name.length * (main ? charWidth.routeName : charWidth.name) + 6
        item.energy = placeLevelLabel(x, ew, y - 19, y - 3, active)
        item.name = placeLevelLabel(x, nw, y + 3, y + 19, active)
        labels.push(item)
      }
      const barrier = main ? barrierOf(s, route, model.byId, phase) : null
      if (!barrier) continue
      const value = numberText(convert(barrier.value, unit), digits)
      if (showArrow) {
        const xr = X(barrier.ref.x) + hw, yr = Y(convert(barrier.ref[phase], unit))
        const tip = item.name ? item.name.y1 + 2 : y + 3
        // A short or descending gap cannot fit the arrowhead below the name.
        const below = yr - tip >= 10
        const center = item.name ? (item.name.x0 + item.name.x1) / 2 : x
        const xt = below ? center : Math.max(x + hw, item.name?.x1 ?? x) + 10
        const yt = below ? tip : y
        const midY = (yr + yt + (below ? 8 : 0)) / 2
        const box = placeBarrierValue(xt, midY, value.length * charWidth.routeEnergy + 4, clip, [...levels, ...placed], paths)
        placed.push(box)
        brackets.push({ state: s, xr, yr, xt, yt, text: value, box })
      } else if (item.name) {
        const text = `${q}‡ ${value}`
        const bw = text.length * charWidth.barrier + 10
        const box = { x0: x - bw / 2, x1: x + bw / 2, y0: y + 19, y1: y + 34 }
        if (!overlaps(box, placed)) { item.barrier = { box, text }; placed.push(box) }
      }
    }
    return { labels, brackets }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [states, phase, unit, digits, view, size, route, onRoute, inPreview, inWindow, hover, levelGroups, paths])

  const ticks = useMemo(() => {
    const lo = eMin - ePad, hi = eMax + ePad
    const step = tickStep((hi - lo) / view.k, Math.max(3, Math.round((inner.y1 - inner.y0) / 90)))
    const out: number[] = []
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Number(v.toPrecision(12)))
    return { values: out, step }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eMin, eMax, view.k, size.height])
  const tickDigits = Math.max(0, -Math.floor(Math.log10(ticks.step)))

  const windowBand = (() => {
    const w = windowIds.map((id) => model.byId.get(id)!).filter(Boolean)
    if (!w.length) return null
    const xs2 = w.map((s) => X(s.x))
    return { x: Math.min(...xs2) - hw - 14, w: Math.max(...xs2) - Math.min(...xs2) + 2 * hw + 28 }
  })()

  function handlePlotPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || tool !== 'text') return
    if (event.target instanceof Element && event.target.closest('.energy-map-zoom, .canvas-annotation, [role="menu"]')) return
    const rect = host.current?.getBoundingClientRect()
    if (!rect) return
    event.preventDefault()
    event.stopPropagation()
    const safeK = view.k > 0 ? view.k : 1
    onCreateTextAnnotation?.({
      x: (event.clientX - rect.left - view.tx) / safeK,
      y: (event.clientY - rect.top - view.ty) / safeK,
    })
  }

  function pointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return
    if (tool === 'text') return
    if (tool === 'select') {
      if (!(event.target instanceof Element && event.target.closest('.level-hit, .edge-hit'))) {
        onSelectAnnotation?.(null)
        setOpenGroup(null)
        onClearFocus?.()
      }
      return
    }
    drag.current = { x: event.clientX, y: event.clientY, tx: view.tx, ty: view.ty, moved: false }
  }
  function pointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d) return
    const dx = event.clientX - d.x, dy = event.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved) {
      d.moved = true
      setDragging(true)
      try {
        event.currentTarget.setPointerCapture?.(event.pointerId)
      } catch {
        // Synthetic pointer events in tests may not have an active pointer.
      }
    }
    setView((v) => clampView({ ...v, tx: d.tx + dx, ty: d.ty + dy }))
  }
  function pointerUp() {
    setDragging(false)
    setTimeout(() => { drag.current = null })
  }
  const clicked = () => tool !== 'text' && !drag.current?.moved
  function pick(group: LevelGroup) {
    if (!clicked()) return
    onSelectAnnotation?.(null)
    const id = group.levels[0].id
    if (group.levels.length === 1) { onPickState(id); return }
    setHover(null)
    onPreview(null)
    setOpenGroup(id)
  }

  const levelClass = (s: State) => {
    const parts = ['level']
    if (onRoute.has(s.id)) parts.push('is-route')
    else if (inPreview.has(s.id)) parts.push('is-preview')
    if (inWindow.has(s.id)) parts.push('is-window')
    if (s.id === focusId || s.id === hover) parts.push('is-focus')
    if (s.ts) parts.push('is-ts')
    return parts.join(' ')
  }

  const hoverState = states.find(state => state.id === hover)
  return (
    <section className="energy-map" data-dc-id="energy-map" aria-label="Energy levels">
      <div
        ref={host}
        className="energy-map-plot"
        data-tool={tool}
        data-dragging={dragging || undefined}
        onPointerDown={handlePlotPointerDown}
      >
        {!states.length && <EmptyState className="comparison-empty" icon={ChartNoAxesCombined} title="No relative energies in this phase" />}
        {states.length > 0 && size.width > 0 && (
          <svg width={size.width} height={size.height} role="group" tabIndex={0} aria-label={`${route.name} route, ${q} in ${unitLabel(unit)}. Arrow keys move along the route, up and down change route.`}
            onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}
            onKeyDown={(event) => {
              const action = { ArrowLeft: () => onStep(-1), ArrowRight: () => onStep(1), ArrowUp: () => onCycleRoute(-1), ArrowDown: () => onCycleRoute(1),
                '+': () => zoomAt(1.25), '=': () => zoomAt(1.25), '-': () => zoomAt(0.8), '0': () => setView({ k: 1, tx: 0, ty: 0 }) }[event.key]
              if (!action) return
              event.preventDefault(); action()
            }}>
            <defs>
              <clipPath id="plot-clip"><rect x={clip.x0} y={clip.y0} width={Math.max(0, clip.x1 - clip.x0)} height={Math.max(0, clip.y1 - clip.y0)} /></clipPath>
              <marker id="barrier-head" viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M1.5 1 7 4l-5.5 3" className="barrier-head" /></marker>
            </defs>
            <g className="axis" aria-hidden="true">
              {ticks.values.map((v) => {
                const y = Y(v)
                if (y < inner.y0 - 24 || y > inner.y1 + 8) return null
                return <g key={v}><line x1={inner.x0 - (compact ? 4 : 10)} x2={inner.x1 + 10} y1={y} y2={y} className={Math.abs(v) < 1e-9 ? 'grid is-zero' : 'grid'} />
                  <text x={inner.x0 - (compact ? 8 : 16)} y={y + 4} textAnchor="end">{numberText(v, tickDigits)}</text></g>
              })}
              <text className="axis-title" data-dc-id="axis-title" transform={`translate(${compact ? 11 : 14} ${(inner.y0 + inner.y1) / 2}) rotate(-90)`} textAnchor="middle">{q} <tspan className="axis-unit">({unitLabel(unit)})</tspan></text>
            </g>
            <g clipPath="url(#plot-clip)">
              {windowBand && <rect className="window-band" data-dc-id="window-band" x={windowBand.x} y={inner.y0 - 28} width={windowBand.w} height={inner.y1 - inner.y0 + 44} rx={14} />}
              <g className="edges">
                {paths.map(({ edge: e, main, preview, x1, y1, x2, y2 }) => {
                  const cls = main ? 'edge is-route' : preview ? 'edge is-preview' : 'edge'
                  return <g key={e.id} style={{ '--series': `var(--series-${e.group})` } as React.CSSProperties}>
                    <line className={cls} x1={x1} y1={y1} x2={x2} y2={y2} />
                    <line className="edge-hit" x1={x1} y1={y1} x2={x2} y2={y2}
                      onPointerEnter={() => onPreview({ edge: e })} onPointerLeave={() => onPreview(null)}
                      onClick={() => { if (!clicked()) return; onSelectAnnotation?.(null); onPickEdge(e) }} />
                  </g>
                })}
              </g>
              <g className="brackets" aria-hidden="true">
                {brackets.map(({ state, xr, yr, xt, yt, text, box }) => (
                  <g key={state.id} className="barrier" data-dc-id={`barrier-${state.name}`}>
                    <line className="barrier-guide" x1={xr} x2={xt} y1={yr} y2={yr} />
                    <line className="barrier-shaft" x1={xt} x2={xt} y1={yr} y2={yt} markerEnd="url(#barrier-head)" />
                    <text className="barrier-value" x={(box.x0 + box.x1) / 2} y={box.y0 + 12} textAnchor="middle">{text}</text>
                  </g>
                ))}
              </g>
              <g className="levels">
                {levelGroups.flatMap(group => group.levels.map(({ id, x, y }) => {
                  const s = model.byId.get(id)!
                  return <g key={s.id} className={levelClass(s)} style={{ '--series': `var(--series-${s.group})` } as React.CSSProperties}
                    data-node={s.id} data-dc-id={`level-${s.name}`}>
                    <line className="level-line" x1={x - hw} x2={x + hw} y1={y} y2={y} />
                    {group.levels.length === 1 && <rect className="level-hit" x={group.hitLeft} y={group.hitTop} width={group.hitRight - group.hitLeft} height={group.hitBottom - group.hitTop}
                      onPointerEnter={() => { setHover(s.id); onPreview({ state: s.id }) }} onPointerLeave={() => { setHover((h) => (h === s.id ? null : h)); onPreview(null) }}
                      onClick={() => pick(group)} />}
                  </g>
                }))}
                {levelGroups.filter(g => g.marker).map(group => <rect key={group.levels[0].id} className="level-hit" data-overlapping-levels={group.levels.length}
                  x={group.hitLeft} y={group.hitTop} width={group.hitRight - group.hitLeft} height={group.hitBottom - group.hitTop} onClick={() => pick(group)}>
                  <title>{group.levels.map(p => model.byId.get(p.id)!.name).join(', ')}</title>
                </rect>)}
              </g>
              <g className="labels" aria-hidden="true" pointerEvents="none">
                {labels.map(({ state: s, energy, name, barrier }) => {
                  const x = X(s.x), y = Y(convert(s[phase], unit))
                  const cls = onRoute.has(s.id) ? 'is-route' : inPreview.has(s.id) ? 'is-preview' : ''
                  return <g key={s.id} className={`label ${cls}${inWindow.has(s.id) ? ' is-window' : ''}`}>
                    {energy && <text className="label-energy" x={(energy.x0 + energy.x1) / 2} y={y - 6} textAnchor="middle">{numberText(convert(s[phase], unit), digits)}</text>}
                    {name && <text className="label-name" x={(name.x0 + name.x1) / 2} y={y + 15} textAnchor="middle">{s.name}</text>}
                    {barrier && <g className="label-barrier"><rect x={barrier.box.x0} y={barrier.box.y0} width={barrier.box.x1 - barrier.box.x0} height={15} rx={7.5} />
                      <text x={x} y={barrier.box.y0 + 11} textAnchor="middle">{barrier.text}</text></g>}
                  </g>
                })}
              </g>
            </g>
          </svg>
        )}
        {annotations.length > 0 && (
          <div
            className="energy-map-annotations"
            style={{ transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.k})` }}
          >
            {annotations.map((annotation) => (
              <CanvasAnnotationView
                key={annotation.id}
                annotation={annotation}
                editing={annotation.id === editingAnnotationId}
                selected={annotation.id === selectedAnnotationId}
                zoom={view.k}
                onSelect={(id) => onSelectAnnotation?.(id)}
                onBeginEdit={(id) => onBeginEditAnnotation?.(id)}
                onBeginMove={(id) => onBeginMoveAnnotation?.(id)}
                onMove={(id, position) => onMoveAnnotation?.(id, position)}
                onUpdateText={(id, text) => onUpdateTextAnnotation?.(id, text)}
                onDelete={(id) => onDeleteAnnotation?.(id)}
                onOpenContextMenu={(request) => onOpenAnnotationContextMenu?.(request)}
              />
            ))}
          </div>
        )}
        {levelGroups.filter(g => g.marker).map(group => {
          const id = group.levels[0].id
          return <LevelChoices key={id} group={group} model={model} route={route} phase={phase} unit={unit} digits={digits} focusId={focusId}
            open={openGroup === id} onOpenChange={open => { setOpenGroup(open ? id : null); setHover(null); onPreview(null) }}
            onPreview={state => { setHover(state); onPreview({ state }) }} onPick={onPickState} />
        })}
        {hoverState && !labels.find((l) => l.state.id === hoverState.id && l.name && l.energy) && (() => {
          const x = X(hoverState.x), y = Y(convert(hoverState[phase], unit))
          return <div className="level-peek" style={{ left: x, top: y + 10 }}>
            <strong>{hoverState.name}</strong><span>{q} {numberText(convert(hoverState[phase], unit), digits)}</span>
          </div>
        })()}
        <div className="energy-map-zoom" data-dc-id="zoom" data-place="below">
          <ZoomControls zoom={view.k} onZoomIn={() => zoomAt(1.25)} onZoomOut={() => zoomAt(0.8)} onReset={() => setView({ k: 1, tx: 0, ty: 0 })} />
        </div>
        <span className="sr-only" aria-live="polite">{shown.name}</span>
      </div>
    </section>
  )
}
