export type LevelPoint = { id: string; x: number; y: number }
export type Box = { x0: number; x1: number; y0: number; y1: number }
export type LevelGroup = {
  levels: LevelPoint[]
  x: number
  top: number
  bottom: number
  hitLeft: number
  hitRight: number
  hitTop: number
  hitBottom: number
  marker?: Box
  hideMarker?: boolean
}

export const overlaps = (a: Box, boxes: Box[]) => boxes.some(b => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0)

const hitRadius = 18

export function layoutLevelGroups(points: LevelPoint[], halfWidth: number, bounds: Box): LevelGroup[] {
  const groups: LevelGroup[] = []
  const visible = points.filter(point => point.x + halfWidth >= bounds.x0 && point.x - halfWidth <= bounds.x1 && point.y + 3 >= bounds.y0 && point.y - 3 <= bounds.y1)
    .sort((a, b) => a.x - b.x || a.y - b.y)
  const columns = [...new Set(visible.map(point => point.x))]
  const hitColumns = new Map(columns.map((x, i) => [x, {
    hitLeft: Math.max(x - halfWidth - 4, ((columns[i - 1] ?? -Infinity) + x) / 2),
    hitRight: Math.min(x + halfWidth + 4, (x + (columns[i + 1] ?? Infinity)) / 2),
  }]))
  for (const point of visible) {
    const last = groups.at(-1)
    if (last && point.x === last.x && point.y - last.bottom <= hitRadius) {
      last.levels.push(point)
      last.bottom = point.y
      last.hitBottom = point.y + hitRadius
    } else {
      let hitTop = point.y - hitRadius
      if (last && point.x === last.x && hitTop < last.hitBottom) {
        hitTop = (last.bottom + point.y) / 2
        last.hitBottom = hitTop
      }
      groups.push({ levels: [point], x: point.x, top: point.y, bottom: point.y, ...hitColumns.get(point.x)!, hitTop, hitBottom: point.y + hitRadius })
    }
  }

  const lines = visible.map(p => ({ x0: p.x - halfWidth - 1, x1: p.x + halfWidth + 1, y0: p.y - 3, y1: p.y + 3 }))
  const markers: Box[] = []
  for (const group of groups) {
    if (group.levels.length < 2) continue
    const width = 19 + 7 * String(group.levels.length).length
    const mid = Math.max(bounds.y0 + 9, Math.min(bounds.y1 - 9, (group.top + group.bottom) / 2))
    let anchor: Box | undefined
    let marker: Box | undefined
    for (const dy of [0, -2, 2, -4, 4, -8, 8, -12, 12, -18, 18, -24, 24, -32, 32]) {
      for (const left of [group.x + halfWidth + 3, group.x - halfWidth - 3 - width]) {
        const x0 = Math.max(bounds.x0, Math.min(bounds.x1 - width, left))
        const y0 = Math.max(bounds.y0, Math.min(bounds.y1 - 18, mid + dy - 9))
        const box = { x0, x1: x0 + width, y0, y1: y0 + 18 }
        anchor ??= box
        if (!overlaps(box, markers) && !overlaps(box, lines)) {
          marker = box
          break
        }
      }
      if (marker) break
    }
    group.marker = marker ?? anchor
    group.hideMarker = !marker
    if (marker) markers.push(marker)
  }
  return groups
}
