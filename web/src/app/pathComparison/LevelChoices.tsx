import { Check } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { convert, numberText, unitLabel, type Model, type Phase, type Route, type Unit } from './model'
import type { LevelGroup } from './levelLayout'

export function LevelChoices({ group, model, route, phase, unit, digits, focusId, open, onOpenChange, onPreview, onPick }: {
  group: LevelGroup; model: Model; route: Route; phase: Phase; unit: Unit; digits: number; focusId: string | null
  open: boolean; onOpenChange: (open: boolean) => void; onPreview: (id: string) => void; onPick: (id: string) => void
}) {
  const box = group.marker!
  const states = group.levels.map(point => model.byId.get(point.id)!)
  const label = `Choose among ${states.length} overlapping states: ${states.map(state => state.name).join(', ')}`
  let content
  if (open) {
    const energies = states.map(state => convert(state[phase], unit))
    const distinct = new Set(energies).size
    let precision = Math.max(digits, unit === 'hartree' ? 6 : 4)
    while (precision < 10 && new Set(energies.map(e => numberText(e, precision))).size < distinct) precision++
    const spread = energies[0] - energies[energies.length - 1]
    const selected = states.find(state => state.id === focusId) ?? states.find(state => route.ids.includes(state.id))
    content = <DropdownMenuContent className="comparison-popup w-80 max-w-[calc(100vw-16px)]" aria-label={label} align="start" loop>
      <div className="flex items-baseline justify-between gap-2 border-b border-border px-2 py-2 text-small">
        <strong className="text-ui">{states.length} states</strong>
        <span className="text-muted-foreground tabular-nums">Spread {numberText(spread, precision)} {unitLabel(unit)}</span>
      </div>
      <DropdownMenuRadioGroup value={selected?.id ?? ''} onValueChange={onPick}>
        {states.map((state, i) => {
          const path = route.ids.includes(state.id) ? route : model.routes.find(r => r.ids.includes(state.id))
          const index = path?.ids.indexOf(state.id) ?? -1
          const previous = path && model.byId.get(path.ids[index - 1])?.name
          const next = path && model.byId.get(path.ids[index + 1])?.name
          const context = (previous || next) && [previous, '…', next].filter(Boolean).join(' → ')
          return <DropdownMenuRadioItem key={state.id} value={state.id} disabled={!path} textValue={state.name}
            className="grid min-h-11 grid-cols-[12px_minmax(0,1fr)_auto_12px] gap-2" onFocus={() => onPreview(state.id)} onPointerEnter={() => onPreview(state.id)}>
            <span aria-hidden="true" className="h-[3px] rounded-full" style={{ backgroundColor: `var(--series-${state.group})` }} />
            <span className="min-w-0"><span className="block break-words text-ui">{state.name}</span>
              {context && <span className="block break-words text-small font-normal text-muted-foreground">{context}</span>}
            </span>
            <span className="text-ui tabular-nums">{numberText(energies[i], precision)}</span>
            {state.id === selected?.id && <Check size={12} aria-hidden="true" />}
          </DropdownMenuRadioItem>
        })}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  }
  return <DropdownMenu modal={false} open={open} onOpenChange={onOpenChange}>
    <DropdownMenuTrigger asChild><button type="button" aria-label={label} title={label}
      className={`level-count ui-control absolute inline-flex items-center justify-center gap-[3px] rounded-control border border-solid border-border bg-popover p-0 text-caption leading-none font-medium text-foreground tabular-nums hover:border-ring/60 aria-expanded:border-ring aria-expanded:text-accent-foreground${group.hideMarker ? ' pointer-events-none opacity-0 focus-visible:opacity-100 aria-expanded:opacity-100' : ''}`}
      style={{ left: box.x0, top: box.y0, width: box.x1 - box.x0, height: box.y1 - box.y0 }}>
      <span aria-hidden="true" className="grid w-[7px] gap-px">{states.slice(0, 3).map(state => <span key={state.id} className="h-[2px] rounded-full" style={{ backgroundColor: `var(--series-${state.group})` }} />)}</span>
      {states.length}
    </button></DropdownMenuTrigger>
    {content}
  </DropdownMenu>
}
