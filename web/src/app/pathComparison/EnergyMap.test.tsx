import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { FlowNode } from '@/domain/projectPackages'
import { EnergyMap } from './EnergyMap'
import { layoutLevelGroups } from './levelLayout'
import { buildComparisonModel } from './model'

beforeEach(() => {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600)
})
afterEach(() => vi.restoreAllMocks())

const node = (id: string, energy: number, kind: FlowNode['kind'] = 'intermediate'): FlowNode => ({
  id, label: id, kind, formula: '', method: '', solvent: '', energyGas: energy,
  energySolution: energy, energyUnit: 'kcal/mol', position: { x: 0, y: 0 },
})

it.each(['TS1-R', 'TS1-R with a long name'])('anchors the barrier to the displayed name of %s', name => {
  const model = buildComparisonModel([node('TS1-Rf', -23.48), node(name, -9.21, 'transition')], [
    { id: 'step', sourceId: 'TS1-Rf', targetId: name, label: '' },
  ])
  const { container } = render(<EnergyMap model={model} phase="solution" unit="kcal/mol" decimals={2} route={model.routes[0]}
    previewRoute={null} windowIds={[name]} focusId={name} presentation={{ current: {} }} onPickState={vi.fn()}
    onPickEdge={vi.fn()} onPreview={vi.fn()} onStep={vi.fn()} onCycleRoute={vi.fn()} />)

  const label = screen.getByText(name, { selector: '.label-name' })
  const shaft = container.querySelector('.barrier-shaft')!
  const guide = container.querySelector('.barrier-guide')!
  expect(shaft.getAttribute('x2')).toBe(label.getAttribute('x'))
  expect(shaft.getAttribute('x1')).toBe(shaft.getAttribute('x2'))
  const gap = Number(shaft.getAttribute('y2')) - Number(label.getAttribute('y'))
  expect(gap).toBeGreaterThan(0)
  expect(gap).toBeLessThan(10)
  expect(guide.getAttribute('x2')).toBe(shaft.getAttribute('x1'))
  expect(guide.getAttribute('y2')).toBe(shaft.getAttribute('y1'))
  expect(container.querySelector('.barrier-value')).toHaveTextContent('14.27')
})

it.each([0.2343, 0])('offers each state at a crowded plateau with a %s kcal/mol gap', gap => {
  const nodes = [node('Start', 0), node('Lower', -20), node('Upper', -20 + gap)]
  const edges = nodes.slice(1).map(({ id }) => ({ id: `to-${id}`, sourceId: 'Start', targetId: id, label: '' }))
  const model = buildComparisonModel(nodes, edges)
  const pick = vi.fn()
  const { container } = render(<EnergyMap model={model} phase="solution" unit="kcal/mol" decimals={1} route={model.routes[0]}
    previewRoute={null} windowIds={[]} focusId={null} presentation={{ current: {} }} onPickState={pick}
    onPickEdge={vi.fn()} onPreview={vi.fn()} onStep={vi.fn()} onCycleRoute={vi.fn()} />)

  for (const name of ['Lower', 'Upper']) {
    fireEvent.click(container.querySelector('[data-overlapping-levels="2"]')!)
    const menu = screen.getByRole('menu')
    expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(2)
    expect(menu).toHaveTextContent(`Spread ${gap.toFixed(4)} kcal/mol`)
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: new RegExp(`^${name}`) }))
    expect(pick).toHaveBeenLastCalledWith(name)
  }
  fireEvent.click(container.querySelector('[data-node="Start"] .level-hit')!)
  expect(pick).toHaveBeenLastCalledWith('Start')
  expect(screen.queryByRole('menu')).toBeNull()
})

it('keeps neighbouring columns and offscreen states out of the visible plateau hit area', () => {
  const groups = layoutLevelGroups([
    { id: 'clipped', x: 40, y: -10 }, { id: 'visible', x: 40, y: 5 },
    { id: 'neighbour', x: 50, y: 5 }, { id: 'next', x: 40, y: 30 },
  ], 12, { x0: 0, x1: 100, y0: 0, y1: 60 })
  const [visible, next, neighbour] = groups
  expect(groups.map(group => group.levels.map(point => point.id))).toEqual([['visible'], ['next'], ['neighbour']])
  expect(visible.hitRight).toBeLessThanOrEqual(neighbour.hitLeft)
  expect(visible.hitBottom).toBeLessThanOrEqual(next.hitTop)
})
