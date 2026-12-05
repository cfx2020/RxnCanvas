import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { FlowNode } from '@/domain/projectPackages'
import { EnergyMap } from './EnergyMap'
import { layoutLevelGroups } from './levelLayout'
import { buildComparisonModel } from './model'

afterEach(() => vi.restoreAllMocks())

it.each([0.2343, 0])('offers each state at a crowded plateau with a %s kcal/mol gap', gap => {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600)
  const node = (id: string, energy: number): FlowNode => ({
    id, label: id, kind: 'intermediate', formula: '', method: '', solvent: '', energyGas: energy,
    energySolution: energy, energyUnit: 'kcal/mol', position: { x: 0, y: 0 },
  })
  const nodes = [node('Start', 0), node('Lower', -20), node('Upper', -20 + gap)]
  const edges = nodes.slice(1).map(({ id }) => ({ id: `to-${id}`, sourceId: 'Start', targetId: id, label: '' }))
  const model = buildComparisonModel(nodes, edges, 'Start')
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
