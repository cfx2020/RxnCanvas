import { defaultEnergyDecimalPlaces, defaultEnergyDisplayOptions } from "../app/energyDisplay"
import { buildComparisonModel, convert, numberText, tickStep, unitLabel } from "../app/pathComparison/model"
import type { ReportExportContext } from "./reportExports"
import { xmlEscape } from "./reportXml"

// The light path-comparison palette, including when the workbench is in dark mode.
const seriesColors: Record<string, string> = {
  shared: "#4f6475", blue: "#2865ad", rose: "#b03f78", orange: "#b35f17",
  ochre: "#857414", violet: "#7656c0", aqua: "#127f92", green: "#4c8429",
}
const font = "Arial, sans-serif"
const labelHeight = 54
const rowHeight = 29
const labelGap = 16
const minPlateau = 64

type Level = {
  id: string
  name: string
  value: string
  nameWidth: number
  valueWidth: number
  color: string
  width: number
  x: number
  y: number
}

// Equal or nearly equal energies can share a column, but never a label box.
function layoutColumn(levels: Level[], left: number) {
  const clusters: Level[][] = []
  for (const level of levels) {
    const cluster = clusters.at(-1)
    if (cluster && level.y - cluster.at(-1)!.y < labelHeight) cluster.push(level)
    else clusters.push([level])
  }
  const widths = clusters.map(cluster => cluster.reduce((sum, level) => sum + level.width + labelGap, 0))
  const width = Math.max(...widths)
  clusters.forEach((cluster, index) => {
    let offset = left + (width - widths[index]) / 2
    for (const level of cluster) {
      level.x = offset + (level.width + labelGap) / 2
      offset += level.width + labelGap
    }
  })
  return width
}

function endLabels(levels: Level[], top: number, bottom: number, nameX: number, valueX: number) {
  const positions: number[] = []
  for (const level of levels) positions.push(Math.max(level.y, (positions.at(-1) ?? top - rowHeight) + rowHeight))
  for (let i = positions.length - 1; i >= 0; i--) {
    positions[i] = Math.min(positions[i], (positions[i + 1] ?? bottom + rowHeight) - rowHeight)
  }
  return levels.map((level, i) => {
    const y = positions[i]
    return `<g fill="${level.color}">
      <path d="M${level.x + level.width / 2} ${level.y} L${nameX - 24} ${y} h12" stroke="${level.color}" stroke-width="1.5" fill="none"/>
      <text x="${nameX}" y="${y + 5}" font-size="14">${xmlEscape(level.name)}</text>
      <text x="${valueX}" y="${y + 5}" text-anchor="end" font-weight="bold">${level.value}</text>
    </g>`
  }).join("\n")
}

export function buildReportSvg(context: ReportExportContext, measure: (text: string, size: number) => number) {
  const model = buildComparisonModel(context.nodes, context.edges)
  const options = context.energyDisplayOptions ?? defaultEnergyDisplayOptions
  const { outputUnit: unit, decimalPlaces = defaultEnergyDecimalPlaces(unit) } = options
  const phase = model.states.some(state => Number.isFinite(state[options.energySource]))
    ? options.energySource : options.energySource === "solution" ? "gas" : "solution"
  const states = model.states.filter(state => Number.isFinite(state[phase]))
  if (!states.length) throw new Error("No relative energies available to plot.")
  const values = states.map(state => convert(state[phase], unit))
  const low = Math.min(0, ...values), high = Math.max(0, ...values)
  const span = high - low || convert(2, unit)
  const maxDepth = model.edges.length ? Math.max(...states.map(state => state.x)) : states.length - 1
  const endCount = states.filter(state => state.x === maxDepth).length
  const plotHeight = Math.max(350, Math.min(1000, 270 + maxDepth * 62), endCount * rowHeight)
  const top = 94, bottom = top + plotHeight, height = bottom + 58
  const yAt = (energy: number) => top + ((high === low ? span / 2 : high) - energy) * plotHeight / span
  const step = tickStep(span, Math.max(4, Math.round(plotHeight / 84)))
  const tickDigits = Math.max(0, -Math.floor(Math.log10(step)))
  const ticks = []
  for (let i = Math.ceil((low === high ? -span / 2 : low) / step); i <= (high === low ? span / 2 : high) / step; i++) {
    ticks.push({ y: yAt(i * step), label: numberText(i * step, tickDigits), zero: i === 0 })
  }
  const left = 58 + Math.max(...ticks.map(tick => measure(tick.label, 14)))
  const columns = new Map<number, Level[]>()
  const levels = states.map((state, index) => {
    const name = state.name || state.node.formula
    const value = numberText(values[index], decimalPlaces)
    const nameWidth = measure(name, 14) + 8
    const valueWidth = measure(value, 16) + 8
    const width = Math.max(minPlateau, nameWidth + 2, valueWidth + 2)
    const level = {
      id: state.id, name, value, nameWidth, valueWidth, width,
      x: 0, y: yAt(values[index]), color: seriesColors[state.group],
    }
    const depth = model.edges.length ? state.x : index
    const column = columns.get(depth) ?? []
    column.push(level)
    columns.set(depth, column)
    return level
  })
  for (const column of columns.values()) column.sort((a, b) => a.y - b.y)
  const last = columns.get(maxDepth)!
  const crowdedEnd = last.some((level, index) => index > 0 && level.y - last[index - 1].y < labelHeight)
  const gap = Math.max(64, 470 / Math.max(1, columns.size) - 45)
  let right = left + 12
  let labels = ""
  for (const [depth, column] of [...columns].sort(([a], [b]) => a - b)) {
    if (depth === maxDepth && crowdedEnd) {
      for (const level of column) {
        level.width = minPlateau
        level.x = right + minPlateau / 2
      }
      const nameX = right + 174
      right = nameX + Math.max(...last.map(level => level.nameWidth)) + 12 + Math.max(...last.map(level => level.valueWidth))
      labels = endLabels(last, top, bottom + 12, nameX, right)
    } else {
      right += layoutColumn(column, right)
      if (depth < maxDepth) right += gap
    }
  }
  const title = context.title || context.projectLabel
  const width = Math.ceil(Math.max(460, right + 36, left + measure(title, 22) + 36))
  const byId = new Map(levels.map(level => [level.id, level]))
  const paths = model.edges.map(edge => {
    const a = byId.get(edge.from), b = byId.get(edge.to)
    if (!a || !b) return ""
    const direction = Math.sign(b.x - a.x)
    return `<line x1="${a.x + direction * a.width / 2}" y1="${a.y}" x2="${b.x - direction * b.width / 2}" y2="${b.y}" stroke="${seriesColors[edge.group]}"/>`
  })
  const gridEnd = crowdedEnd ? last[0].x + minPlateau / 2 + 10 : right
  const axis = phase === "solution" ? "ΔGsol" : "ΔEgas"
  const grid = ticks.map(tick => `<line x1="${left}" x2="${gridEnd}" y1="${tick.y}" y2="${tick.y}" stroke="${tick.zero ? "#bdcdd7" : "#e2e9ee"}"/>
    <text x="${left - 12}" y="${tick.y + 5}" text-anchor="end">${tick.label}</text>`)
  const plateaus = levels.map(level => `<line x1="${level.x - level.width / 2}" x2="${level.x + level.width / 2}" y1="${level.y}" y2="${level.y}" stroke="${level.color}"/>`)
  const captions = levels.filter(level => !crowdedEnd || !last.includes(level)).map(level => `<g transform="translate(${level.x} ${level.y})">
    <rect x="${-level.valueWidth / 2}" y="-23" width="${level.valueWidth}" height="19" fill="white"/>
    <rect x="${-level.nameWidth / 2}" y="4" width="${level.nameWidth}" height="20" fill="white"/>
    <text y="-8" font-weight="bold">${level.value}</text>
    <text y="19" font-size="14" fill="${level.color}">${xmlEscape(level.name)}</text>
  </g>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${font}" font-size="16" fill="#172d40" stroke-linecap="round">
  <rect width="100%" height="100%" fill="white"/>
  <text x="${left}" y="42" font-size="22" font-weight="bold">${xmlEscape(title)}</text>
  <g fill="#597084" font-size="14">
    ${grid.join("\n")}
    <text transform="translate(28 ${(top + bottom) / 2}) rotate(-90)" text-anchor="middle" font-size="16" font-weight="bold">${axis} (${unitLabel(unit)})</text>
  </g>
  <g stroke-width="2" stroke-opacity="0.76">${paths.join("\n")}</g>
  <g stroke-width="4">${plateaus.join("\n")}</g>
  <g text-anchor="middle">${captions.join("\n")}</g>
  ${labels}
</svg>`
}

export async function buildPngReport(context: ReportExportContext): Promise<Uint8Array> {
  const canvas = document.createElement("canvas")
  const drawing = canvas.getContext("2d")
  if (!drawing) throw new Error("Could not create the PNG drawing surface.")
  const svg = buildReportSvg(context, (text, size) => {
    drawing.font = `bold ${size}px ${font}`
    return Math.ceil(drawing.measureText(text).width)
  })
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await image.decode()
  const scale = Math.min(2, 16384 / Math.max(image.width, image.height), Math.sqrt(32_000_000 / (image.width * image.height)))
  canvas.width = Math.ceil(image.width * scale)
  canvas.height = Math.ceil(image.height * scale)
  drawing.drawImage(image, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"))
  if (!blob) throw new Error("Could not encode the energy diagram as a PNG.")
  return new Uint8Array(await blob.arrayBuffer())
}
