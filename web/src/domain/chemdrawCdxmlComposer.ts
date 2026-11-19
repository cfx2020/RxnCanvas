type ChemDrawCdxmlEnergyLevel = {
  label: string
  relative: number | null
  x: number
  y: number
}

type ChemDrawCdxmlEnergyLink = {
  source: {
    x: number
    y: number
  }
  target: {
    x: number
    y: number
  }
}

export type ChemDrawCdxmlExchange = ChemDrawCdxmlEnergyLink & {
  additions: string[]
  releases: string[]
}

type ChemDrawCdxmlStructure = {
  label: string
  kind: string
  x: number
  above: boolean
  cdxml?: string
}

type ChemDrawCdxmlEnergyDiagram = {
  title: string
  levels: ChemDrawCdxmlEnergyLevel[]
  links: ChemDrawCdxmlEnergyLink[]
  structures: ChemDrawCdxmlStructure[]
  exchanges: ChemDrawCdxmlExchange[]
}

type CdxmlAttributes = Record<string, string | number | boolean | null | undefined>
type CdxmlChild = CdxmlElement | string

type CdxmlElement = {
  tag: string
  attributes?: CdxmlAttributes
  children?: CdxmlChild[]
}

type CoordinateBounds = {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

const fontIds = {
  label: "148",
  bold: "150",
} as const

const colors = [
  { r: "1", g: "1", b: "1" },
  { r: "0", g: "0", b: "0" },
  { r: "1", g: "0", b: "0" },
  { r: "1", g: "1", b: "0" },
  { r: "0", g: "1", b: "0" },
  { r: "0", g: "1", b: "1" },
  { r: "0", g: "0", b: "1" },
  { r: "1", g: "0", b: "1" },
]

const idReferenceAttributes = new Set([
  "B",
  "E",
  "object",
  "SupersededBy",
  "BracketedObjects",
  "CrossingBonds",
  "BondOrdering",
  "ConnectionOrder",
  "ExternalConnectionPoint",
  "HeadAttachment",
  "TailAttachment",
  "ContainedObjects",
])

const coordinateAttributes = new Set([
  "p",
  "BoundingBox",
  "Head3D",
  "Tail3D",
  "Center3D",
  "MajorAxisEnd3D",
  "MinorAxisEnd3D",
  "CurvePoints",
])

const colorAttributes = new Set(["color", "bgcolor", "FillColor"])

export const chemDrawBondLength = 14.4
export const chemDrawCaptionLimit = 24

const acsDrawingStyle = {
  LabelSize: 10,
  CaptionSize: 10,
  HashSpacing: 2.5,
  MarginWidth: 1.6,
  LineWidth: 0.6,
  BoldWidth: 2,
  BondLength: chemDrawBondLength,
  BondSpacing: 18,
  ChainAngle: 120,
}
const importedStyleOverrides = new Set([
  ...Object.keys(acsDrawingStyle), "BondSpacingAbs", "LabelLineHeight", "CaptionLineHeight",
])

class CdxmlIdAllocator {
  private current = 900000

  next(): string {
    const id = String(this.current)
    this.current += 1
    return id
  }
}

export function composeChemDrawEnergyDiagramCdxml(diagram: ChemDrawCdxmlEnergyDiagram): string {
  const ids = new CdxmlIdAllocator()
  const connectors = diagram.links.map(link => {
    const { start, end } = connectorEndpoints(link)
    return cdxmlBondLine(ids, start.x, start.y, end.x, end.y, "Dash")
  })
  const levels = diagram.levels.flatMap((level) => cdxmlEnergyLevel(ids, level))
  const occupied = levels.filter(element => element.tag === "t").map(element => coordinateBounds([element])!)
  const exchanges = diagram.exchanges.flatMap(exchange => cdxmlExchange(ids, exchange, occupied))
  const profile = [
    ...connectors,
    ...levels,
    ...exchanges,
  ]
  const profileBounds = coordinateBounds(profile)
  const body = profileBounds
    ? [...profile, ...cdxmlStructureRows(ids, diagram.structures, profileBounds)]
    : profile
  const bounds = coordinateBounds(body)
  const margin = 14
  const offsetX = margin - (bounds?.minX ?? 0)
  const offsetY = margin - (bounds?.minY ?? 0)
  translateCoordinates(body, offsetX, offsetY)
  const width = (bounds?.maxX ?? 0) + offsetX + margin
  const height = (bounds?.maxY ?? 0) + offsetY + margin
  const root = cdxmlElement("CDXML", chemDrawRootAttributes({ title: diagram.title, width, height }), [
    cdxmlElement("colortable", {}, colors.map((color) => cdxmlElement("color", color))),
    cdxmlElement("fonttable", {}, [
      cdxmlElement("font", { id: fontIds.label, charset: "x-mac-roman", name: "Arial" }),
      cdxmlElement("font", { id: fontIds.bold, charset: "x-mac-roman", name: "Arial Bold" }),
    ]),
    cdxmlElement("page", {
      id: ids.next(),
      BoundingBox: `0 0 ${round(width)} ${round(height)}`,
      DrawingSpace: "poster",
      Width: round(width),
      Height: round(height),
      HeaderPosition: margin,
      FooterPosition: round(height - margin),
      PrintTrimMarks: "no",
      HeightPages: 1,
      WidthPages: 1,
    }, body),
  ])
  const cdxml = `<?xml version="1.0" encoding="UTF-8" ?>\n<!DOCTYPE CDXML SYSTEM "https://static.chemistry.revvitycloud.com/cdxml/CDXML.dtd" >\n${serializeCdxml(root)}`
  preflightChemDrawCdxml(cdxml)
  return cdxml
}

export function preflightChemDrawCdxml(cdxml: string): void {
  if (cdxml.includes("<!--")) {
    throw new Error("CDXML preflight failed: generated document contains XML comments.")
  }
  const document = parseCdxml(cdxml, "generated document")
  if (document.documentElement.tagName !== "CDXML") {
    throw new Error("CDXML preflight failed: root element is not CDXML.")
  }

  const ids = new Set<string>()
  forEachElement(document.documentElement, (element) => {
    const id = element.getAttribute("id")
    if (!id) return
    if (ids.has(id)) throw new Error(`CDXML preflight failed: duplicate id ${id}.`)
    ids.add(id)
  })

  for (const bond of Array.from(document.getElementsByTagName("b"))) {
    const begin = bond.getAttribute("B")
    const end = bond.getAttribute("E")
    if (!begin || !end) throw new Error(`CDXML preflight failed: bond ${bond.getAttribute("id") ?? "(unlabeled)"} is missing B/E references.`)
    if (!ids.has(begin)) throw new Error(`CDXML preflight failed: bond ${bond.getAttribute("id") ?? "(unlabeled)"} references missing begin node ${begin}.`)
    if (!ids.has(end)) throw new Error(`CDXML preflight failed: bond ${bond.getAttribute("id") ?? "(unlabeled)"} references missing end node ${end}.`)
  }

  const availableFonts = new Set(Array.from(document.getElementsByTagName("font")).map((font) => font.getAttribute("id")).filter(Boolean))
  forEachElement(document.documentElement, (element) => {
    for (const attribute of ["font", "LabelFont", "CaptionFont"]) {
      const value = element.getAttribute(attribute)
      if (value && !availableFonts.has(value)) {
        throw new Error(`CDXML preflight failed: ${attribute} references missing font ${value}.`)
      }
    }
  })

  const colorCount = document.getElementsByTagName("color").length
  forEachElement(document.documentElement, (element) => {
    for (const attribute of colorAttributes) {
      const value = element.getAttribute(attribute)
      if (value == null || value === "") continue
      const index = Number(value)
      if (!Number.isInteger(index) || index < 0 || index >= colorCount) {
        throw new Error(`CDXML preflight failed: ${attribute} references missing color ${value}.`)
      }
    }
  })
}

function chemDrawRootAttributes(diagram: { title: string; width: number; height: number }): CdxmlAttributes {
  return {
    CreationProgram: "ChemDraw 25.0.2.7",
    Name: `${diagram.title}.cdxml`,
    BoundingBox: `0 0 ${round(diagram.width)} ${round(diagram.height)}`,
    WindowPosition: "0 0",
    WindowSize: "0 0",
    FractionalWidths: "yes",
    InterpretChemically: "yes",
    ShowAtomQuery: "yes",
    ShowAtomStereo: "no",
    ShowAtomEnhancedStereo: "no",
    ShowAtomNumber: "no",
    ShowResidueID: "no",
    ShowBondQuery: "yes",
    ShowBondRxn: "yes",
    ShowBondStereo: "no",
    ShowTerminalCarbonLabels: "no",
    ShowNonTerminalCarbonLabels: "no",
    HideImplicitHydrogens: "no",
    ...acsDrawingStyle,
    LabelFont: fontIds.label,
    LabelFace: "96",
    CaptionFont: fontIds.label,
    LabelJustification: "Auto",
    CaptionJustification: "Left",
    AminoAcidTermini: "HOH",
    ShowSequenceTermini: "yes",
    ShowSequenceBonds: "yes",
    ShowSequenceUnlinkedBranches: "no",
    ShowPrimeLabels: "no",
    ResidueWrapCount: "40",
    PrintMargins: "36 36 36 36",
    ChemPropName: "",
    ChemPropFormula: "Chemical Formula: ",
    ChemPropExactMass: "Exact Mass: ",
    ChemPropMolWt: "Molecular Weight: ",
    ChemPropMOverZ: "m/z: ",
    ChemPropAnalysis: "Elemental Analysis: ",
    ChemPropBoilingPt: "Boiling Point: ",
    ChemPropMeltingPt: "Melting Point: ",
    ChemPropCritTemp: "Critical Temp: ",
    ChemPropCritPres: "Critical Pres: ",
    ChemPropCritVol: "Critical Vol: ",
    ChemPropGibbs: "Gibbs Energy: ",
    ChemPropLogP: "Log P: ",
    ChemPropMR: "MR: ",
    ChemPropHenry: "Henry's Law: ",
    ChemProptPSA: "tPSA: ",
    ChemPropID: "",
    ChemPropFragmentLabel: "",
    color: "0",
    bgcolor: "1",
    RxnAutonumberStart: "1",
    RxnAutonumberConditions: "no",
    RxnAutonumberStyle: "Roman",
    RxnAutonumberFormat: "(#)",
  }
}

function connectorEndpoints(link: ChemDrawCdxmlEnergyLink) {
  const direction = link.source.x <= link.target.x ? 1 : -1
  const start = { x: link.source.x + direction * chemDrawBondLength / 2, y: link.source.y }
  const end = { x: link.target.x - direction * chemDrawBondLength / 2, y: link.target.y }
  return { start, end }
}

function cdxmlExchange(
  ids: CdxmlIdAllocator,
  exchange: ChemDrawCdxmlExchange,
  occupied: CoordinateBounds[],
): CdxmlElement[] {
  const { start, end } = connectorEndpoints(exchange)
  const length = Math.hypot(end.x - start.x, end.y - start.y)
  if (length < 1) return []
  const tangent = { x: (end.x - start.x) / length, y: (end.y - start.y) / length }
  const radius = chemDrawBondLength
  const candidates = [0.5, 0.35, 0.65].flatMap(fraction => [1, -1].map(side => {
    const normal = { x: tangent.y * side, y: -tangent.x * side }
    const touch = { x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction }
    // A radius normal to the connector gives the arc an exactly parallel tangent.
    const center = { x: touch.x + normal.x * radius, y: touch.y + normal.y * radius }
    const tail = exchange.additions.length
      ? { x: center.x - tangent.x * radius, y: center.y - tangent.y * radius }
      : touch
    const head = exchange.releases.length
      ? { x: center.x + tangent.x * radius, y: center.y + tangent.y * radius }
      : touch
    const labels = [
      ...exchangeTermLabels(ids, exchange.additions, tail, { x: normal.x - tangent.x, y: normal.y - tangent.y }),
      ...exchangeTermLabels(ids, exchange.releases, head, { x: normal.x + tangent.x, y: normal.y + tangent.y }),
    ]
    const angle = side * (exchange.additions.length && exchange.releases.length ? 180 : 90)
    const startAngle = Math.atan2(tail.y - center.y, tail.x - center.x)
    const arc = Array.from({ length: 17 }, (_, index) => {
      const theta = startAngle - angle * Math.PI / 180 * index / 16
      return { x: center.x + Math.cos(theta) * radius, y: center.y + Math.sin(theta) * radius }
    })
    const bounds = [
      ...labels.map(label => coordinateBounds([label])!),
      ...arc.slice(1).map((point, index) => ({
        minX: Math.min(arc[index].x, point.x), minY: Math.min(arc[index].y, point.y),
        maxX: Math.max(arc[index].x, point.x), maxY: Math.max(arc[index].y, point.y),
      })),
    ]
    const overlap = bounds.reduce((sum, bounds) => sum + occupied.reduce((total, other) => total
      + Math.max(0, Math.min(bounds.maxX, other.maxX) - Math.max(bounds.minX, other.minX) + 4)
      * Math.max(0, Math.min(bounds.maxY, other.maxY) - Math.max(bounds.minY, other.minY) + 4), 0), 0)
    return { center, head, tail, labels, bounds, overlap, angle }
  }))
  const { center, head, tail, labels, bounds, angle } = candidates.reduce((best, candidate) => (
    candidate.overlap < best.overlap ? candidate : best
  ))
  occupied.push(...bounds)
  const id = ids.next()
  return [
    cdxmlElement("arrow", {
      id,
      Z: id,
      BoundingBox: `${round(center.x - radius)} ${round(center.y - radius)} ${round(center.x + radius)} ${round(center.y + radius)}`,
      color: "0",
      FillType: "None",
      ArrowheadHead: "Full",
      ArrowheadType: "Solid",
      HeadSize: "800",
      ArrowheadCenterSize: "700",
      ArrowheadWidth: "200",
      AngularSize: angle,
      Head3D: `${round(head.x)} ${round(head.y)} 0`,
      Tail3D: `${round(tail.x)} ${round(tail.y)} 0`,
      Center3D: `${round(center.x)} ${round(center.y)} 0`,
      MajorAxisEnd3D: `${round(center.x + radius)} ${round(center.y)} 0`,
      MinorAxisEnd3D: `${round(center.x)} ${round(center.y + radius)} 0`,
    }),
    ...labels,
  ]
}

function exchangeTermLabels(
  ids: CdxmlIdAllocator,
  terms: string[],
  endpoint: { x: number; y: number },
  direction: { x: number; y: number },
): CdxmlElement[] {
  if (!terms.length) return []
  const values = terms.flatMap((term, index) => index ? ["+", shortText(term)] : [shortText(term)])
  const texts = values.map((value, index) => cdxmlText(ids, 0, index * 12, value))
  const bounds = coordinateBounds(texts)!
  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY
  const length = Math.hypot(direction.x, direction.y)
  const dx = direction.x / length
  const dy = direction.y / length
  const distance = 6 + Math.abs(dx) * width / 2 + Math.abs(dy) * height / 2
  translateCoordinates(texts,
    endpoint.x + dx * distance - (bounds.minX + bounds.maxX) / 2,
    endpoint.y + dy * distance - (bounds.minY + bounds.maxY) / 2)
  return texts
}

function cdxmlEnergyLevel(ids: CdxmlIdAllocator, level: ChemDrawCdxmlEnergyLevel): CdxmlElement[] {
  const energy = formatRelative(level.relative)
  const name = shortText(level.label)
  const texts = [
    cdxmlText(ids, level.x, level.y - 5, energy, { bold: true }),
    cdxmlText(ids, level.x, level.y + 12, name, { bold: true }),
  ]
  return [
    cdxmlBondLine(ids, level.x - chemDrawBondLength / 2, level.y, level.x + chemDrawBondLength / 2, level.y, "Bold"),
    ...texts,
  ]
}

function cdxmlStructureRows(
  ids: CdxmlIdAllocator,
  structures: ChemDrawCdxmlStructure[],
  profile: CoordinateBounds,
): CdxmlElement[] {
  const center = (profile.minX + profile.maxX) / 2
  const ordered = [...structures].sort((a, b) => a.x - b.x)
  const gap = 8
  return [true, false].flatMap(above => {
    const blocks = ordered.filter(item => item.above === above).flatMap(item => {
      const name = shortText(item.label)
      const elements = item.cdxml
        ? importCdxmlPageElements(ids, item.cdxml, item.label, item.kind)
        : []
      if (elements.length === 0) {
        const caption = cdxmlText(ids, 0, 0, name, { bold: true })
        return [{ elements: [caption], bounds: coordinateBounds([caption])! }]
      }
      const bounds = coordinateBounds(elements)
      if (!bounds) return []
      elements.push(cdxmlText(ids, 0, bounds.maxY + 12, name, { bold: true }))
      return [{ elements, bounds: coordinateBounds(elements)! }]
    })
    if (blocks.length === 0) return []
    const width = blocks.reduce((total, { bounds }) => total + bounds.maxX - bounds.minX, 0) + gap * (blocks.length - 1)
    const height = Math.max(...blocks.map(({ bounds }) => bounds.maxY - bounds.minY))
    const bottom = above ? profile.minY - gap : profile.maxY + gap + height
    let x = center - width / 2
    return blocks.flatMap(({ elements, bounds }) => {
      translateCoordinates(elements, x - bounds.minX, bottom - bounds.maxY)
      x += bounds.maxX - bounds.minX + gap
      return elements
    })
  })
}

function cdxmlBondLine(
  ids: CdxmlIdAllocator,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  display: "Bold" | "Dash",
): CdxmlElement {
  const fragmentId = ids.next()
  const beginId = ids.next()
  const endId = ids.next()
  const bondId = ids.next()
  return cdxmlElement("fragment", {
    id: fragmentId,
    BoundingBox: `${round(Math.min(x1, x2))} ${round(Math.min(y1, y2))} ${round(Math.max(x1, x2))} ${round(Math.max(y1, y2))}`,
    Z: fragmentId,
  }, [
    cdxmlElement("n", { id: beginId, p: `${round(x1)} ${round(y1)}`, Z: beginId, AS: "N" }),
    cdxmlElement("n", { id: endId, p: `${round(x2)} ${round(y2)}`, Z: endId, AS: "N" }),
    cdxmlElement("b", {
      id: bondId,
      Z: bondId,
      color: "0",
      B: beginId,
      E: endId,
      Display: display,
      BS: "N",
    }),
  ])
}

function cdxmlText(
  ids: CdxmlIdAllocator,
  x: number,
  y: number,
  value: string,
  options: { width?: number; bold?: boolean } = {},
): CdxmlElement {
  const size = acsDrawingStyle.CaptionSize
  const width = options.width ?? Math.max(28, value.length * size * 0.55)
  return cdxmlElement("t", {
    id: ids.next(),
    p: `${round(x)} ${round(y)}`,
    BoundingBox: `${round(x - width / 2)} ${round(y - size * 0.9)} ${round(x + width / 2)} ${round(y + size * 0.2)}`,
    CaptionJustification: "Center",
    Justification: "Center",
    LineHeight: "auto",
    Z: ids.next(),
    color: "0",
    Warning: "Chemical Interpretation is not possible for this label",
  }, [
    cdxmlElement("s", {
      font: options.bold ? fontIds.bold : fontIds.label,
      size: String(size),
      color: "0",
      face: options.bold ? "1" : "0",
    }, [value]),
  ])
}

function importCdxmlPageElements(
  ids: CdxmlIdAllocator,
  cdxml: string,
  label: string,
  kind?: string,
): CdxmlElement[] {
  const document = parseCdxml(cdxml, `structure fragment for "${label}"`)
  const source = document.getElementsByTagName("page")[0] ?? document.documentElement
  const sourceElements = Array.from(source.childNodes).filter((child): child is Element => (
    child.nodeType === 1 && !["colortable", "fonttable"].includes((child as Element).tagName)
  ))
  if (sourceElements.length === 0) return []
  // Indigo omits collapsed-label positions; ChemDraw otherwise relocates them on import.
  for (const node of Array.from(source.querySelectorAll('n[NodeType="Fragment"]'))) {
    const label = Array.from(node.children).find((child) => child.tagName === "t")
    const fragment = Array.from(node.children).find((child) => child.tagName === "fragment")
    const members = Array.from(fragment?.children ?? [])
    const connections = members.filter((child) => child.getAttribute("NodeType") === "ExternalConnectionPoint")
    const connectionId = connections.length === 1 ? connections[0].getAttribute("id") : null
    const bridge = connectionId ? members.find((child) => child.tagName === "b"
      && [child.getAttribute("B"), child.getAttribute("E")].includes(connectionId)) : undefined
    const attachmentId = bridge?.getAttribute(bridge.getAttribute("B") === connectionId ? "E" : "B")
    const attachment = members.find((child) => child.tagName === "n" && child.getAttribute("id") === attachmentId)
    const position = node.getAttribute("p") ?? label?.getAttribute("p") ?? attachment?.getAttribute("p")
    if (position) {
      if (!node.hasAttribute("p")) node.setAttribute("p", position)
      if (label && !label.hasAttribute("p")) label.setAttribute("p", position)
    }
  }
  const idMap = new Map<string, string>()
  sourceElements.forEach((element) => collectSourceIds(element, idMap, ids))
  const imported = sourceElements
    .map((element) => cloneCdxmlElement(element, idMap))
    .filter((element): element is CdxmlElement => Boolean(element))
  const bondLength = medianVisibleBondLength(imported)
    ?? (Number(source.getAttribute("BondLength") ?? document.documentElement.getAttribute("BondLength")) || acsDrawingStyle.BondLength)
  const scale = acsDrawingStyle.BondLength / bondLength
  imported.forEach((element) => transformCoordinates(element, scale, 0, 0))
  let bounds = coordinateBounds(imported)
  if (!bounds) return imported

  if (kind === "transition") {
    const left = bounds.minX - 5
    const right = bounds.maxX + 5
    const top = bounds.minY - 4
    const bottom = Math.max(bounds.maxY + 4, top + 24)
    const bracketId = ids.next()
    imported.push(
      cdxmlElement("graphic", {
        id: bracketId,
        Z: bracketId,
        GraphicType: "Bracket",
        BracketType: "SquarePair",
        BoundingBox: `${round(left)} ${round(top)} ${round(right)} ${round(bottom)}`,
        color: "0",
      }),
      cdxmlText(ids, right + 5, top + 2, "\u2021", { width: 8 }),
    )
    bounds = coordinateBounds(imported)!
  }
  const offsetX = -(bounds.minX + bounds.maxX) / 2
  const offsetY = -bounds.minY
  translateCoordinates(imported, offsetX, offsetY)
  return imported
}

function medianVisibleBondLength(elements: CdxmlElement[]): number | null {
  const atoms = new Map<string, number[]>()
  const bonds: CdxmlElement[] = []
  visitVisibleElements(elements, (element) => {
    if (element.tag === "n" && typeof element.attributes?.p === "string") {
      atoms.set(String(element.attributes.id), numericAttributeValues(element.attributes.p))
    }
    if (element.tag === "b") bonds.push(element)
  })
  const lengths = bonds.flatMap((bond) => {
    const begin = atoms.get(String(bond.attributes?.B))
    const end = atoms.get(String(bond.attributes?.E))
    if (!begin || !end) return []
    const length = Math.hypot(begin[0] - end[0], begin[1] - end[1])
    return Number.isFinite(length) && length > 0 ? [length] : []
  }).sort((a, b) => a - b)
  if (!lengths.length) return null
  const middle = Math.floor(lengths.length / 2)
  return lengths.length % 2 ? lengths[middle] : (lengths[middle - 1] + lengths[middle]) / 2
}

function collectSourceIds(element: Element, idMap: Map<string, string>, ids: CdxmlIdAllocator): void {
  const id = element.getAttribute("id")
  if (id && !idMap.has(id)) idMap.set(id, ids.next())
  Array.from(element.children).forEach((child) => collectSourceIds(child, idMap, ids))
}

function cloneCdxmlElement(element: Element, idMap: Map<string, string>): CdxmlElement | null {
  if (["colortable", "fonttable", "page", "CDXML"].includes(element.tagName)) return null
  if (element.tagName === "graphic" && element.getAttribute("SymbolType") === "Absolute") return null
  const attributes: CdxmlAttributes = {}
  Array.from(element.attributes).forEach((attribute) => {
    if (importedStyleOverrides.has(attribute.name)) return
    // Text and container bounds from the source no longer match the ACS font size.
    if (attribute.name === "BoundingBox" && ["t", "fragment", "group"].includes(element.tagName)) return
    attributes[attribute.name] = rewriteImportedAttribute(attribute.name, attribute.value, idMap)
  })
  if (element.tagName === "s") {
    attributes.font = fontIds.label
    attributes.size = acsDrawingStyle.LabelSize
  }
  if (element.tagName === "n") attributes.ShowAtomEnhancedStereo = "no"
  const children: CdxmlChild[] = []
  Array.from(element.childNodes).forEach((child) => {
    if (child.nodeType === 1) {
      const cloned = cloneCdxmlElement(child as Element, idMap)
      if (cloned) children.push(cloned)
      return
    }
    if (child.nodeType === 3) {
      const text = child.textContent ?? ""
      if (text.trim()) children.push(text)
    }
  })
  return cdxmlElement(element.tagName, attributes, children)
}

function rewriteImportedAttribute(name: string, value: string, idMap: Map<string, string>): string {
  if (name === "id") return idMap.get(value) ?? value
  if (idReferenceAttributes.has(name)) {
    return value.split(/\s+/).map((part) => idMap.get(part) ?? part).join(" ")
  }
  if (name === "font" || name === "LabelFont" || name === "CaptionFont") return fontIds.label
  if (colorAttributes.has(name)) return normalizeColorReference(value)
  return value
}

function normalizeColorReference(value: string): string {
  const index = Number(value)
  if (!Number.isInteger(index) || index < 0 || index >= colors.length) return "0"
  return value
}

function coordinateBounds(elements: CdxmlElement[]): CoordinateBounds | null {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  const addPoint = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  visitVisibleElements(elements, (element) => {
    Object.entries(element.attributes ?? {}).forEach(([name, value]) => {
      if (!coordinateAttributes.has(name) || typeof value !== "string") return
      const numbers = numericAttributeValues(value)
      const stride = name.endsWith("3D") ? 3 : 2
      for (let index = 0; index + 1 < numbers.length; index += stride) addPoint(numbers[index], numbers[index + 1])
    })
    if (element.tag === "t" && !element.attributes?.BoundingBox && typeof element.attributes?.p === "string") {
      const [x, y] = numericAttributeValues(element.attributes.p)
      const runs = element.children?.filter((child): child is CdxmlElement => typeof child !== "string" && child.tag === "s") ?? []
      const width = runs.reduce((sum, run) => sum + (run.children?.join("").length ?? 0) * Number(run.attributes?.size ?? 10) * 0.65, 0)
      // Include room for label alignment and chemically generated subscripts.
      addPoint(x - Math.max(7, width), y - 10)
      addPoint(x + Math.max(7, width), y + 10)
    }
  })
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null
}

function visitVisibleElements(elements: CdxmlElement[], visitor: (element: CdxmlElement) => void): void {
  for (const element of elements) {
    if (element.attributes?.Visible === "no") continue
    visitor(element)
    const children = element.children?.filter((child): child is CdxmlElement => (
      typeof child !== "string" && !(element.tag === "n" && child.tag === "fragment")
    )) ?? []
    visitVisibleElements(children, visitor)
  }
}

function translateCoordinates(elements: CdxmlElement[], x: number, y: number): void {
  // Apply one rounded offset so placement preserves distances at export precision.
  const offsetX = Number(round(x))
  const offsetY = Number(round(y))
  if (offsetX || offsetY) elements.forEach(element => transformCoordinates(element, 1, offsetX, offsetY))
}

function transformCoordinates(element: CdxmlElement, scale: number, offsetX: number, offsetY: number): void {
  Object.entries(element.attributes ?? {}).forEach(([name, value]) => {
    if (coordinateAttributes.has(name) && typeof value === "string") {
      element.attributes![name] = transformCoordinateAttribute(name, value, scale, offsetX, offsetY)
    }
  })
  element.children?.forEach((child) => {
    if (typeof child !== "string") transformCoordinates(child, scale, offsetX, offsetY)
  })
}

function transformCoordinateAttribute(name: string, value: string, scale: number, offsetX: number, offsetY: number): string {
  const values = numericAttributeValues(value)
  if (values.length === 0) return value
  const stride = name.endsWith("3D") ? 3 : 2
  return values.map((number, index) => {
    const position = index % stride
    if (position === 0) return round(number * scale + offsetX)
    if (position === 1) return round(number * scale + offsetY)
    return round(number)
  }).join(" ")
}

function numericAttributeValues(value: string): number[] {
  return value.split(/\s+/).map((part) => Number(part)).filter((number) => Number.isFinite(number))
}

function cdxmlElement(tag: string, attributes: CdxmlAttributes = {}, children: CdxmlChild[] = []): CdxmlElement {
  return { tag, attributes, children }
}

function serializeCdxml(element: CdxmlElement): string {
  const attributes = Object.entries(element.attributes ?? {})
    .filter((entry): entry is [string, string | number | boolean] => entry[1] != null && entry[1] !== false)
    .map(([name, value]) => ` ${name}="${xmlAttribute(String(value))}"`)
    .join("")
  const children = element.children ?? []
  if (children.length === 0) return `<${element.tag}${attributes}/>`
  return `<${element.tag}${attributes}>${children.map((child) => (
    typeof child === "string" ? xmlEscape(child) : serializeCdxml(child)
  )).join("")}</${element.tag}>`
}

function parseCdxml(cdxml: string, label: string): XMLDocument {
  if (typeof DOMParser === "undefined") {
    throw new Error("CDXML preflight failed: DOMParser is unavailable in this runtime.")
  }
  const document = new DOMParser().parseFromString(cdxml, "application/xml")
  const parserError = document.getElementsByTagName("parsererror")[0]
  if (parserError) {
    const detail = parserError.textContent?.trim().replace(/\s+/g, " ").slice(0, 160)
    throw new Error(`CDXML preflight failed: ${label} is not well-formed${detail ? ` (${detail})` : ""}.`)
  }
  return document
}

function forEachElement(element: Element, visitor: (element: Element) => void): void {
  visitor(element)
  Array.from(element.children).forEach((child) => forEachElement(child, visitor))
}

function formatRelative(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(1) : "pending"
}

function shortText(value: string): string {
  return value.length > chemDrawCaptionLimit ? `${value.slice(0, chemDrawCaptionLimit - 3)}...` : value
}

function round(value: number): string {
  return Number.isFinite(value) ? value.toFixed(1).replace(/\.0$/, "") : "0"
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}

function xmlAttribute(value: string): string {
  return xmlEscape(value)
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}
