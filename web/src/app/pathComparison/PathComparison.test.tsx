import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { FlowEdge, FlowNode } from '@/domain/projectPackages'
import PathComparison, { type ComparisonPresentation } from './PathComparison'

vi.mock('@/app/Molecule2DDepiction', () => ({
  Molecule2DDepiction: ({ label }: { label: string }) => <div role="img" aria-label={`${label} 2D structure`} />,
}))
vi.mock('@/app/Molecule3DmolViewer', () => ({
  Molecule3DmolViewer: ({ sourceName }: { sourceName: string }) => <div role="img" aria-label={`${sourceName} 3D structure`} />,
}))

const node = (id: string, energy: number, kind: FlowNode['kind'] = 'intermediate'): FlowNode => ({
  id, label: id, kind, formula: '', method: '', solvent: '', energyGas: energy, energySolution: energy,
  energyUnit: 'kcal/mol', position: { x: 0, y: 0 },
})
const nodes = [node('R1', 0), node('TS1', 12, 'transition'), node('P1', -4), node('End1', -8),
  node('R2', 1), node('TS2', 20, 'transition'), node('P2', -9)]
const edge = (sourceId: string, targetId: string): FlowEdge => ({ id: `${sourceId}-${targetId}`, sourceId, targetId, label: '' })
const edges = [edge('R1', 'TS1'), edge('TS1', 'P1'), edge('P1', 'End1'), edge('R2', 'TS2'), edge('TS2', 'P2')]

beforeEach(() => {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  document.querySelectorAll('[data-comparison-host]').forEach(host => host.remove())
})

function mount(presentation: { current: ComparisonPresentation } = { current: {} }) {
  const controlsHost = document.createElement('div')
  const sidebarHost = document.createElement('div')
  for (const host of [controlsHost, sidebarHost]) {
    host.dataset.comparisonHost = ''
    document.body.append(host)
  }
  const onEdit = vi.fn()
  const onReset = vi.fn()
  const props = {
    nodes, edges, files: [], energy: { energySource: 'solution' as const, outputUnit: 'kcal/mol' as const, decimalPlaces: 1 },
    abbreviateGroups: true, showStructures: true, presentation, hydrate: vi.fn().mockResolvedValue(null),
    tool: 'select' as const, annotations: [], onAnnotationsChange: vi.fn(), toolbarExtraHost: null,
    controlsHost, sidebarHost, actionsRef: { current: null }, onToolbarStateChange: vi.fn(), onEdit, onReset,
  }
  const result = render(<PathComparison {...props} />)
  const cards = () => Array.from(sidebarHost.querySelectorAll<HTMLElement>('.structure-card'))
  const ids = () => cards().map(card => card.dataset.node)
  const pickPlot = (id: string) => fireEvent.click(result.container.querySelector(`[data-node="${id}"] .level-hit`)!)
  const select = (index: number, id: string) => {
    fireEvent.pointerDown(screen.getByRole('button', { name: `Structure in window ${index + 1}` }), { button: 0, ctrlKey: false, pointerType: 'mouse' })
    const option = screen.getAllByRole('menuitemradio').find(item => item.querySelector('span > span')?.textContent === id)
    expect(option).toBeDefined()
    fireEvent.click(option!)
  }
  return { ...result, props, ids, cards, pickPlot, select, onEdit, onReset }
}

it('keeps adjacent structures linked by default and freezes other windows after unlinking', () => {
  const { ids, cards, pickPlot, select } = mount()
  const link = screen.getByRole('switch', { name: 'Link structure selection' })
  expect(link).toBeChecked()
  expect(ids()).toEqual(['R1', 'TS1', 'P1'])
  pickPlot('TS2')
  expect(ids()).toEqual(['R2', 'TS2', 'P2'])

  fireEvent.click(link)
  expect(link).not.toBeChecked()
  expect(ids()).toEqual(['R2', 'TS2', 'P2'])
  select(0, 'TS1')
  expect(ids()).toEqual(['TS1', 'TS2', 'P2'])
  expect(cards()[0]).toHaveAttribute('data-active')
  expect(within(cards()[0]).getByLabelText('ΔG‡ 12.0 kcal/mol from R1')).toHaveTextContent('12.0')

  fireEvent.pointerDown(cards()[2])
  pickPlot('P1')
  expect(ids()).toEqual(['TS1', 'TS2', 'P1'])
  expect(cards()[2]).toHaveAttribute('data-active')
  const strip = screen.getByRole('navigation', { name: 'TS1 route' })
  fireEvent.click(within(strip).getByText('End1', { exact: true }))
  expect(ids()).toEqual(['TS1', 'TS2', 'End1'])
  fireEvent.click(screen.getByRole('button', { name: 'Previous on route' }))
  expect(ids()).toEqual(['TS1', 'TS2', 'P1'])

  fireEvent.click(link)
  expect(link).toBeChecked()
  expect(ids()).toEqual(['TS1', 'P1', 'End1'])
  expect(screen.queryByRole('button', { name: 'Structure in window 1' })).not.toBeInTheDocument()
})

it('preserves independent selections through window count, 2D/3D, remounts and separate canvas presentations', () => {
  const presentation = { current: {} as ComparisonPresentation }
  const first = mount(presentation)
  fireEvent.click(screen.getByRole('switch', { name: 'Link structure selection' }))
  first.select(0, 'TS2')
  first.select(2, 'End1')
  fireEvent.click(screen.getByRole('button', { name: 'Compare two' }))
  expect(first.ids()).toEqual(['TS2', 'TS1'])
  expect(first.cards()[1]).toHaveAttribute('data-active')
  fireEvent.click(screen.getByRole('button', { name: '3D' }))
  expect(first.ids()).toEqual(['TS2', 'TS1'])
  expect(within(first.cards()[0]).getByRole('img', { name: 'TS2 3D structure' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Compare three' }))
  expect(first.ids()).toEqual(['TS2', 'TS1', 'End1'])
  first.unmount()

  const other = mount()
  expect(other.ids()).toEqual(['R1', 'TS1', 'P1'])
  expect(screen.getByRole('switch', { name: 'Link structure selection' })).toBeChecked()
  other.unmount()
  const restored = mount(presentation)
  expect(restored.ids()).toEqual(['TS2', 'TS1', 'End1'])
  expect(screen.getByRole('switch', { name: 'Link structure selection' })).not.toBeChecked()
  expect(within(restored.cards()[0]).getByRole('img', { name: 'TS2 3D structure' })).toBeInTheDocument()
})

it('pairs 2D and 3D per column when maximized and restores the sidebar mode with the new selections', async () => {
  const { ids, cards, select } = mount()
  fireEvent.click(screen.getByRole('button', { name: '3D' }))
  const maximize = screen.getByRole('button', { name: 'Maximize structure comparison' })
  fireEvent.click(maximize)
  const dialog = screen.getByRole('dialog', { name: 'Structure comparison' })
  const checkPairs = (names: string[]) => {
    const columns = within(dialog).getAllByRole('article')
    expect(columns).toHaveLength(names.length)
    columns.forEach((column, index) => {
      const images = within(column).getAllByRole('img')
      expect(images.map(image => image.getAttribute('aria-label'))).toEqual([
        names[index] + ' 2D structure', names[index] + ' 3D structure',
      ])
    })
  }
  checkPairs(['R1', 'TS1', 'P1'])
  fireEvent.click(within(dialog).getByRole('switch', { name: 'Link structure selection' }))
  select(1, 'TS2')
  checkPairs(['R1', 'TS2', 'P1'])
  fireEvent.click(within(dialog).getByRole('button', { name: 'Compare two' }))
  checkPairs(['R1', 'TS2'])
  fireEvent.click(within(dialog).getByRole('button', { name: 'Restore structure panel' }))
  await waitFor(() => expect(maximize).toHaveFocus())
  expect(ids()).toEqual(['R1', 'TS2'])
  expect(within(cards()[1]).getByRole('img')).toHaveAccessibleName('TS2 3D structure')
})

it('targets structure editing and reset at the chosen independent node and recovers if that node is removed', () => {
  const presentation = { current: {} as ComparisonPresentation }
  const result = mount(presentation)
  fireEvent.click(screen.getByRole('switch', { name: 'Link structure selection' }))
  result.select(0, 'TS2')
  fireEvent.click(screen.getByRole('button', { name: 'Edit 2D structure of TS2' }))
  expect(result.onEdit).toHaveBeenCalledWith('TS2', expect.any(HTMLElement))
  const changedNodes = nodes.map(state => state.id === 'TS2' ? { ...state, manualStructureMolfile: 'edited' } : state)
  result.rerender(<PathComparison {...result.props} nodes={changedNodes} />)
  fireEvent.click(screen.getByRole('button', { name: 'Restore TS2' }))
  expect(result.onReset).toHaveBeenCalledWith('TS2')
  result.rerender(<PathComparison {...result.props} nodes={nodes.filter(state => state.id !== 'TS2')} />)
  expect(result.ids()).not.toContain('TS2')
  expect(result.ids()).toHaveLength(3)
})
