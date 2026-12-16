import {
  buildCdxmlReport,
  buildReportSvg,
  buildXlsxWorkbook,
  defaultReportExportOptions,
  reportExportFormats,
  type ReportExportContext,
} from "./reportExports"
import { composeChemDrawEnergyDiagramCdxml, preflightChemDrawCdxml } from "./chemdrawCdxmlComposer"
import { strFromU8, unzipSync } from "fflate"
import { defaultEnergyDisplayOptions, energyTableRows, kcalPerHartree } from "../app/energyDisplay"

const nodes: ReportExportContext["nodes"] = [
  {
    id: "node-a",
    label: "Reactant <A>",
    formula: "C4H6",
    kind: "reactant",
    method: "wB97X-D",
    solvent: "Toluene",
    energyGas: -100,
    energySolution: -100.01,
    energyUnit: "hartree",
    charge: 0,
    spinMultiplicity: 1,
    energyTable: {
      egasHartree: -100,
      gasBasisFunctions: 120,
      ggasHartree: -99.9,
      ggas1mHartree: -99.899,
      esolHartree: -100.02,
      solBasisFunctions: 120,
      gsolHartree: -100.01,
    },
    manualStructureCdxml: "<CDXML><page id=\"1\"><fragment id=\"2\"><n id=\"3\" p=\"0 0\" Element=\"6\"/></fragment></page></CDXML>",
    position: { x: -180, y: 40 },
  },
  {
    id: "node-ts",
    label: "TS & B",
    formula: "C8H8",
    kind: "transition",
    method: "wB97X-D",
    solvent: "Toluene",
    energyGas: -99.98,
    energySolution: -99.97,
    energyUnit: "hartree",
    charge: 0,
    spinMultiplicity: 1,
    energyTable: {
      egasHartree: -99.98,
      gasBasisFunctions: 180,
      ggasHartree: -99.961,
      ggas1mHartree: -99.96,
      standardStateCorrectionHartree: 0.001,
      esolHartree: -99.99,
      solBasisFunctions: 180,
      gsolHartree: -99.97,
    },
    position: { x: 90, y: -30 },
  },
]
const edges: ReportExportContext["edges"] = [
  { id: "edge-a-ts", sourceId: "node-a", targetId: "node-ts", label: "step" },
]

const context: ReportExportContext = {
  projectLabel: "Diels-Alder Study",
  basename: "Main Route",
  title: "Reaction path report",
  nodes,
  edges,
  rows: energyTableRows(nodes, defaultEnergyDisplayOptions, edges),
}

describe("report exports", () => {
  it("exposes only the original web-default report formats", () => {
    expect(reportExportFormats()).toEqual(["png", "cdxml", "xlsx"])
    expect(defaultReportExportOptions.formats).toEqual(["png", "cdxml", "xlsx"])
  })

  it("builds escaped CDXML diagram content", () => {
    const cdxml = buildCdxmlReport(context)

    expect(cdxml).toContain("<CDXML")
    expect(cdxml).toContain("CreationProgram=\"ChemDraw")
    expect(cdxml).toContain("Reactant &lt;A&gt;")
    expect(cdxml).toContain("TS &amp; B")
    expect(cdxml).toContain(">25.1<")
    expect(cdxml).toContain("<b id=")
    expect(cdxml).toContain("Display=\"Bold\"")
    expect(cdxml).toContain("Display=\"Dash\"")
    expect(cdxml).toContain("<fragment id=")
    expect(cdxml).not.toContain("Relative energy diagram")
    expect(cdxml).not.toContain("kcal/mol")
    expect(cdxml).toContain("bgcolor=\"1\"")
    expect(cdxml).not.toContain("<!--")
    expect(cdxml).not.toContain("<group")
    expect(allCdxmlIdsAreUnique(cdxml)).toBe(true)
    expect(allCdxmlBondRefsExist(cdxml)).toBe(true)
    for (const { start, end } of bondSegments(cdxml, "Bold")) {
      expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeCloseTo(14.4)
    }
    const document = parseCdxml(cdxml)
    const levels = Array.from(document.querySelectorAll('b[Display="Bold"]'))
    for (const [index, bond] of levels.entries()) {
      const atom = document.querySelector(`n[id="${bond.getAttribute("B")}"]`)!
      const [x, y] = atom.getAttribute("p")!.split(" ").map(Number)
      const energy = cdxmlTextPosition(cdxml, context.rows[index].relative!.toFixed(1))!
      const name = cdxmlTextPosition(cdxml, context.nodes[index].label)!
      expect(energy.x).toBeCloseTo(x + 7.2)
      expect(name.x).toBeCloseTo(energy.x)
      expect(y - energy.y).toBe(5)
      expect(name.y - y).toBe(12)
    }
    expect(document.querySelector('graphic[BracketType="SquarePair"]')).toBeNull()
    expect(cdxmlTextPosition(cdxml, "\u2021")).toBeNull()
    const page = document.querySelector("page")!
    expect(page.getAttribute("WidthPages")).toBe("1")
    expect(page.getAttribute("HeightPages")).toBe("1")
    expect(page.getAttribute("PrintTrimMarks")).toBe("no")
  })

  it("draws one continuous connector between adjacent energy levels beneath captions", () => {
    const cdxml = buildCdxmlReport(context)
    const connectors = dashedBondSegments(cdxml)
    const levels = bondSegments(cdxml, "Bold").sort((left, right) => left.start.x - right.start.x)

    expect(connectors).toHaveLength(1)
    expect(levels).toHaveLength(2)
    const stepWidth = levels[1].start.x - levels[0].start.x
    const energyHeight = Math.abs(levels[1].start.y - levels[0].start.y)
    expect(stepWidth).toBeCloseTo(70)
    expect(energyHeight).toBeCloseTo(240 * 25.1 / 31.1, 0)
    expect(connectors[0].start).toEqual(levels[0].end)
    expect(connectors[0].end).toEqual(levels[1].start)
  })

  it("uses equal step spacing and linear energy scaling across a path", () => {
    const energies = [0, 4, 12, 24]
    const nodes = energies.map((_, index) => ({
      ...context.nodes[index % context.nodes.length],
      id: `state-${index}`,
      label: `State ${index + 1}`,
      kind: index === 0 ? "reactant" as const : index === energies.length - 1 ? "product" as const : "intermediate" as const,
      position: { x: index * 100, y: 0 },
    }))
    const rows = energies.map((relative, index) => ({
      ...context.rows[index % context.rows.length],
      nodeId: `state-${index}`,
      label: `State ${index + 1}`,
      kind: nodes[index].kind,
      relative,
    }))
    const cdxml = buildCdxmlReport({
      ...context,
      nodes,
      rows,
      edges: energies.slice(1).map((_, index) => ({
        id: `step-${index}`,
        sourceId: `state-${index}`,
        targetId: `state-${index + 1}`,
        label: "",
      })),
    })
    const levels = bondSegments(cdxml, "Bold").sort((left, right) => left.start.x - right.start.x)
    const connectors = dashedBondSegments(cdxml)
    const xSteps = levels.slice(1).map((level, index) => level.start.x - levels[index].start.x)
    const ySteps = levels.slice(1).map((level, index) => Math.abs(level.start.y - levels[index].start.y))

    expect(levels).toHaveLength(4)
    expect(connectors).toHaveLength(3)
    xSteps.forEach(step => expect(step).toBeCloseTo(60))
    expect(ySteps[1] / ySteps[0]).toBeCloseTo(2)
    expect(ySteps[2] / ySteps[1]).toBeCloseTo(1.5)
    for (const connector of connectors) {
      expect(levels.some(level => level.end.x === connector.start.x && level.end.y === connector.start.y)).toBe(true)
      expect(levels.some(level => level.start.x === connector.end.x && level.start.y === connector.end.y)).toBe(true)
    }
  })

  it("gives a long branched profile more height without widening every column for a long label", () => {
    const states: Array<[string, number]> = [
      ["Start", 0], ["A-1", 24], ["B-1", 6], ["A-2", 26], ["B-2", 5], ["Join", 2],
      ...Array.from({ length: 16 }, (_, index): [string, number] => [`Step-${index}`, index % 2 ? 22 : -8]),
    ]
    states[10][0] = "Intermediate with a particularly long name"
    const steps = [[0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 5],
      ...states.slice(6).map((_, index) => [index + 5, index + 6])]
    const cdxml = buildCdxmlReport({
      ...context,
      nodes: states.map(([label], index) => ({
        ...context.nodes[0], id: label, label, manualStructureCdxml: undefined, position: { x: index * 100, y: 0 },
      })),
      rows: states.map(([label, relative]) => ({ ...context.rows[0], nodeId: label, label, relative })),
      edges: steps.map(([source, target], index) => ({
        id: `step-${index}`, sourceId: states[source][0], targetId: states[target][0], label: "",
      })),
    })
    const levels = bondSegments(cdxml, "Bold")
    const connectors = dashedBondSegments(cdxml)
    const heights = levels.map(level => level.start.y)
    const page = parseCdxml(cdxml).querySelector("page")!
    const [, , width, height] = page.getAttribute("BoundingBox")!.split(" ").map(Number)
    expect(levels).toHaveLength(states.length)
    expect(connectors).toHaveLength(steps.length)
    expect(connectors.every(({ start, end }) => start.x < end.x)).toBe(true)
    expect(connectors.some((line, index) => connectors.slice(index + 1).some(other => segmentsCross(line, other)))).toBe(false)
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(250)
    expect(width / height).toBeLessThan(5)
    expect(page.getAttribute("DrawingSpace")).toBe("poster")
    expect(Number(page.getAttribute("Width"))).toBeCloseTo(width)
    expect(Number(page.getAttribute("Height"))).toBeCloseTo(height)
  })

  it("reorders same-depth levels to avoid crossed branch connectors", () => {
    const states = [
      { id: "start", label: "Start", relative: 0, y: 0 },
      { id: "upper", label: "Upper", relative: 1, y: -100 },
      { id: "lower", label: "Lower", relative: 1.5, y: 100 },
      { id: "upper-end", label: "Upper end", relative: 1, y: 100 },
      { id: "lower-end", label: "Lower end", relative: 1.5, y: -100 },
    ]
    const nodes = states.map((state, index) => ({
      ...context.nodes[index % context.nodes.length],
      id: state.id,
      label: state.label,
      kind: index === 0 ? "reactant" as const : index === states.length - 1 ? "product" as const : "intermediate" as const,
      manualStructureCdxml: undefined,
      position: { x: index * 100, y: state.y },
    }))
    const rows = states.map((state, index) => ({
      ...context.rows[index % context.rows.length],
      nodeId: state.id,
      label: state.label,
      kind: nodes[index].kind,
      relative: state.relative,
    }))
    const edges = [
      ["start", "upper"], ["start", "lower"],
      ["upper", "upper-end"], ["lower", "lower-end"],
    ].map(([sourceId, targetId], index) => ({ id: `branch-${index}`, sourceId, targetId, label: "" }))
    const cdxml = buildCdxmlReport({ ...context, nodes, rows, edges })
    const connectors = dashedBondSegments(cdxml)

    expect(connectors).toHaveLength(edges.length)
    expect(connectors.some((line, index) => connectors.slice(index + 1).some(other => segmentsCross(line, other)))).toBe(false)
    for (const energy of [0, 1, 1.5]) {
      expect(cdxmlTextPosition(cdxml, energy.toFixed(1))).not.toBeNull()
    }
  })

  it("keeps backward graph links attached to the nearest ends of both levels", () => {
    const cdxml = buildCdxmlReport({
      ...context,
      edges: [
        { id: "forward", sourceId: "node-a", targetId: "node-ts", label: "" },
        { id: "backward", sourceId: "node-ts", targetId: "node-a", label: "" },
      ],
    })
    const levels = bondSegments(cdxml, "Bold")
    const connectors = dashedBondSegments(cdxml)

    expect(connectors).toHaveLength(2)
    expect(connectors.some(connector => connector.start.x > connector.end.x)).toBe(true)
    for (const connector of connectors) {
      expect(levels.some(level => (
        (level.start.x === connector.start.x && level.start.y === connector.start.y)
        || (level.end.x === connector.start.x && level.end.y === connector.start.y)
      ))).toBe(true)
      expect(levels.some(level => (
        (level.start.x === connector.end.x && level.start.y === connector.end.y)
        || (level.end.x === connector.end.x && level.end.y === connector.end.y)
      ))).toBe(true)
    }
  })

  it("keeps aligned structure rows outside the compact profile, including participants", () => {
    const structure = (element: number) => `<CDXML BondLength="20"><page><fragment id="1">
      <n id="2" p="0 0" Element="${element}"/>
      <n id="3" p="20 20" Element="${element}"/>
      <b id="4" B="2" E="3"/>
    </fragment></page></CDXML>`
    const cdxml = buildCdxmlReport({
      ...context,
      nodes: [
        { ...context.nodes[0], manualStructureCdxml: structure(6) },
        { ...context.nodes[1], id: "upper", label: "Upper", manualStructureCdxml: structure(28) },
        { ...context.nodes[0], id: "lower", label: "Lower", manualStructureCdxml: structure(8) },
        { ...context.nodes[0], id: "incoming", label: "Incoming", pathRole: "participant", manualStructureCdxml: structure(7) },
        { ...context.nodes[0], id: "outgoing", label: "Outgoing", pathRole: "participant", manualStructureCdxml: structure(9) },
      ],
      rows: [
        context.rows[0],
        { ...context.rows[1], nodeId: "upper", label: "Upper", relative: 5 },
        { ...context.rows[0], nodeId: "lower", label: "Lower", relative: -5 },
      ],
      edges: [
        { id: "upper-path", sourceId: "node-a", targetId: "upper", label: "" },
        { id: "lower-path", sourceId: "node-a", targetId: "lower", label: "" },
        { id: "incoming-edge", sourceId: "incoming", targetId: "upper", label: "", stepRole: "addition", pathEdgeId: "upper-path" },
        { id: "outgoing-edge", sourceId: "lower", targetId: "outgoing", label: "", stepRole: "release", pathEdgeId: "lower-path" },
      ],
    })
    const document = parseCdxml(cdxml)
    const profileHeights = Array.from(document.querySelectorAll('page > fragment > b[Display="Bold"]')).map(bond => (
      Number(document.querySelector(`n[id="${bond.getAttribute("B")}"]`)!.getAttribute("p")!.split(" ")[1])
    ))
    const upperAtoms = Array.from(document.querySelectorAll('n[Element="28"]')).map(atom => (
      atom.getAttribute("p")!.split(" ").map(Number)
    ))
    const lowerAtoms = Array.from(document.querySelectorAll('n[Element="8"]')).map(atom => (
      atom.getAttribute("p")!.split(" ").map(Number)
    ))
    const top = Math.min(...profileHeights)
    const bottom = Math.max(...profileHeights)
    expect(Math.max(...upperAtoms.map(point => point[1]))).toBeLessThan(top - 14)
    const lowerGap = Math.min(...lowerAtoms.map(point => point[1])) - bottom
    expect(lowerGap).toBeGreaterThan(14)
    expect(lowerGap).toBeLessThan(36)
    for (const name of ["Upper", "Lower"]) {
      const captions = Array.from(document.querySelectorAll("page > t")).filter(text => text.textContent === name)
      expect(captions).toHaveLength(2)
      const [, structure] = captions.map(text => text.getAttribute("p")!.split(" ").map(Number))
      if (name === "Upper") {
        expect(top - structure[1]).toBeGreaterThan(14)
        expect(top - structure[1]).toBeLessThan(36)
      } else expect(structure[1]).toBeGreaterThan(bottom + lowerGap)
    }
    const captionY = (label: string) => Array.from(document.querySelectorAll("page > t"))
      .filter(text => text.textContent === label)
      .map(text => Number(text.getAttribute("p")!.split(" ")[1]))
    expect(captionY("Incoming").at(-1)).toBe(captionY("Upper")[1])
    expect(captionY("Outgoing").at(-1)).toBe(captionY("Lower")[1])
    expect(captionY("Reactant <A>")[1]).toBe(captionY("Lower")[1])
    expect(document.querySelectorAll("arrow")).toHaveLength(2)
    const [, , width, height] = document.documentElement.getAttribute("BoundingBox")!.split(" ").map(Number)
    expect(width).toBeLessThan(300)
    expect(height).toBeLessThan(360)
    expect(document.querySelectorAll('graphic[BracketType="SquarePair"]')).toHaveLength(1)
  })

  it("frames only transition structures with square brackets and an upper-right double dagger", () => {
    const manualStructureCdxml = `<CDXML><page><fragment id="1">
      <n id="2" p="0 0" Element="28"><t p="0 0"><s>Ni</s></t></n>
      <n id="3" p="20 0" Element="35" Charge="-1"><t p="20 0"><s>Br</s></t></n>
      <n id="4" p="0 20" Element="6"/>
      <b id="5" B="2" E="3" Order="1" Display="Dash"/>
      <b id="6" B="2" E="4" Order="1" Display="WedgeBegin"/>
    </fragment></page></CDXML>`
    const cdxml = buildCdxmlReport({
      ...context,
      nodes: context.nodes.map((node) => ({ ...node, manualStructureCdxml })),
    })
    const document = parseCdxml(cdxml)
    const brackets = document.querySelectorAll('graphic[GraphicType="Bracket"][BracketType="SquarePair"]')
    expect(brackets).toHaveLength(1)
    const [left, top, right, bottom] = brackets[0].getAttribute("BoundingBox")!.split(" ").map(Number)
    const molecules = Array.from(document.querySelectorAll("page > fragment")).filter((fragment) => fragment.querySelector('n[Element="28"]'))
    expect(molecules).toHaveLength(2)
    let bracketedStructures = 0
    for (const molecule of molecules) {
      expect(molecule.querySelectorAll("n")).toHaveLength(3)
      expect(molecule.querySelectorAll("b")).toHaveLength(2)
      expect(molecule.querySelector('n[Element="35"]')!.getAttribute("Charge")).toBe("-1")
      expect(molecule.querySelectorAll('b[Display="Dash"]')).toHaveLength(1)
      expect(molecule.querySelectorAll('b[Display="WedgeBegin"]')).toHaveLength(1)
      const atomPositions: number[][] = []
      for (const atom of molecule.querySelectorAll("n")) {
        const [x, y] = atom.getAttribute("p")!.split(" ").map(Number)
        atomPositions.push([x, y])
      }
      if (atomPositions.every(([x, y]) => x > left && x < right && y > top && y < bottom)) bracketedStructures += 1
    }
    expect(bracketedStructures).toBe(1)
    const dagger = cdxmlTextPosition(cdxml, "\u2021")!
    expect(dagger.x).toBeGreaterThan(right)
    expect(dagger.y).toBeLessThanOrEqual(top + 3)
    const pageBounds = document.querySelector("page")!.getAttribute("BoundingBox")!.split(" ").map(Number)
    expect(right).toBeLessThan(pageBounds[2])
    expect(bottom).toBeLessThan(pageBounds[3])
  })

  it("places text-only addition and release species on opposite structure rows", () => {
    const cdxml = buildCdxmlReport({
      ...context,
      nodes: [
        ...context.nodes,
        { ...context.nodes[0], id: "incoming", label: "Ligand", pathRole: "participant", manualStructureCdxml: undefined },
        { ...context.nodes[0], id: "outgoing", label: "Solvent", pathRole: "participant", manualStructureCdxml: undefined },
      ],
      edges: [
        ...context.edges,
        { id: "addition", sourceId: "incoming", targetId: "node-ts", label: "", stepRole: "addition", pathEdgeId: "edge-a-ts" },
        { id: "release", sourceId: "node-ts", targetId: "outgoing", label: "", stepRole: "release", pathEdgeId: "edge-a-ts" },
      ],
    })
    const document = parseCdxml(cdxml)
    const profileY = Array.from(document.querySelectorAll('page > fragment > b[Display="Bold"]')).map(bond => (
      Number(document.querySelector(`n[id="${bond.getAttribute("B")}"]`)!.getAttribute("p")!.split(" ")[1])
    ))

    expect(document.querySelectorAll("arrow")).toHaveLength(1)
    const structureCaptionY = (label: string) => Number(Array.from(document.querySelectorAll("page > t"))
      .filter(text => text.textContent === label).at(-1)!.getAttribute("p")!.split(" ")[1])
    expect(structureCaptionY("Ligand")).toBeLessThan(Math.min(...profileY))
    expect(structureCaptionY("Solvent")).toBeGreaterThan(Math.max(...profileY))
  })

  it.each(["addition", "release", "both"] as const)("makes %s arrows tangent to their path connector", mode => {
    for (const [energy, backward] of [[-12, false], [0, false], [25, false], [25, true]] as const) {
      const pathEdgeId = backward ? "return" : "edge-a-ts"
      const cdxml = buildCdxmlReport({
        ...context,
        nodes: [
          ...context.nodes,
          { ...context.nodes[0], id: "incoming", label: "Ligand", coefficient: 2, pathRole: "participant", manualStructureCdxml: undefined },
          { ...context.nodes[0], id: "outgoing", label: "Solvent", pathRole: "participant", manualStructureCdxml: undefined },
        ],
        rows: [context.rows[0], { ...context.rows[1], relative: energy }],
        edges: [
          ...context.edges,
          ...(backward ? [{ id: "return", sourceId: "node-ts", targetId: "node-a", label: "" }] : []),
          ...(mode !== "release" ? [{ id: "addition", sourceId: "incoming", targetId: "node-ts", label: "", stepRole: "addition" as const, pathEdgeId }] : []),
          ...(mode !== "addition" ? [{ id: "release", sourceId: "node-ts", targetId: "outgoing", label: "", stepRole: "release" as const, pathEdgeId }] : []),
        ],
      })
      const arrows = parseCdxml(cdxml).querySelectorAll("arrow")
      expect(arrows).toHaveLength(1)
      const arrow = arrows[0]
      const point = (name: string) => arrow.getAttribute(name)!.split(" ").map(Number)
      const head = point("Head3D")
      const tail = point("Tail3D")
      const center = point("Center3D")
      const radius = Math.hypot(head[0] - center[0], head[1] - center[1])
      const { start, end } = dashedBondSegments(cdxml)[backward ? 1 : 0]
      const dx = end.x - start.x
      const dy = end.y - start.y
      const length = Math.hypot(dx, dy)
      const touch = mode === "addition" ? head : mode === "release" ? tail : [
        start.x + ((center[0] - start.x) * dx + (center[1] - start.y) * dy) / length ** 2 * dx,
        start.y + ((center[0] - start.x) * dx + (center[1] - start.y) * dy) / length ** 2 * dy,
      ]
      expect(Math.abs(dx * (touch[1] - start.y) - dy * (touch[0] - start.x)) / length).toBeLessThan(0.15)
      expect(Math.abs((touch[0] - center[0]) * dx + (touch[1] - center[1]) * dy) / length).toBeLessThan(0.15)
      expect(Math.hypot(touch[0] - center[0], touch[1] - center[1])).toBeCloseTo(radius, 0)
      expect(Math.abs(Number(arrow.getAttribute("AngularSize")))).toBe(mode === "both" ? 180 : 90)
      if (mode === "both") {
        expect(Math.abs((head[0] - tail[0]) * dy - (head[1] - tail[1]) * dx) / length).toBeLessThan(0.15)
      }
      for (const [label, endpoint, other] of [
        ...(mode !== "release" ? [["2 Ligand", tail, head] as const] : []),
        ...(mode !== "addition" ? [["Solvent", head, tail] as const] : []),
      ]) {
        const text = cdxmlTextPosition(cdxml, label)!
        expect(text).not.toBeNull()
        expect(Math.hypot(text.x - endpoint[0], text.y - endpoint[1]))
          .toBeLessThan(Math.hypot(text.x - other[0], text.y - other[1]))
      }
    }
  })

  it("keeps exchange arcs clear of nearby energy and species captions", () => {
    const link = { source: { x: 0, y: 0 }, target: { x: 100, y: 0 } }
    const document = parseCdxml(composeChemDrawEnergyDiagramCdxml({
      title: "Branched route",
      levels: [
        { label: "A", relative: 0, x: 0, y: 0 },
        { label: "B", relative: 0, x: 100, y: 0 },
        { label: "C", relative: 0, x: 35, y: -8 },
      ],
      links: [link],
      structures: [],
      exchanges: [{ ...link, additions: ["In"], releases: ["Out"] }],
    }))
    const arrow = document.querySelector("arrow")!
    const [cx, cy] = arrow.getAttribute("Center3D")!.split(" ").map(Number)
    const [tx, ty] = arrow.getAttribute("Tail3D")!.split(" ").map(Number)
    const radius = Math.hypot(tx - cx, ty - cy)
    const start = Math.atan2(ty - cy, tx - cx)
    const sweep = -Number(arrow.getAttribute("AngularSize")) * Math.PI / 180
    const captions = Array.from(document.querySelectorAll("page > t"))
      .map(text => text.getAttribute("BoundingBox")!.split(" ").map(Number))
    for (let index = 0; index <= 32; index += 1) {
      const angle = start + sweep * index / 32
      const x = cx + radius * Math.cos(angle)
      const y = cy + radius * Math.sin(angle)
      expect(captions.some(([left, top, right, bottom]) => (
        x > left - 1 && x < right + 1 && y > top - 1 && y < bottom + 1
      ))).toBe(false)
    }
  })

  it("retains a participant on every step and combines multiple terms on the same arrow", () => {
    const cdxml = buildCdxmlReport({
      ...context,
      nodes: [
        ...context.nodes,
        { ...context.nodes[0], id: "product", label: "Product", position: { x: 300, y: 0 } },
        { ...context.nodes[0], id: "ligand", label: "Ligand", pathRole: "participant", manualStructureCdxml: undefined },
        { ...context.nodes[0], id: "base", label: "Base", pathRole: "participant", manualStructureCdxml: undefined },
      ],
      rows: [...context.rows, { ...context.rows[0], nodeId: "product", label: "Product", relative: -10 }],
      edges: [
        ...context.edges,
        { id: "finish", sourceId: "node-ts", targetId: "product", label: "" },
        { id: "ligand-first", sourceId: "ligand", targetId: "node-ts", label: "", stepRole: "addition", pathEdgeId: "edge-a-ts" },
        { id: "base-first", sourceId: "base", targetId: "node-ts", label: "", stepRole: "addition", pathEdgeId: "edge-a-ts" },
        { id: "ligand-second", sourceId: "ligand", targetId: "product", label: "", stepRole: "addition", pathEdgeId: "finish" },
      ],
    })
    const document = parseCdxml(cdxml)
    expect(document.querySelectorAll("arrow")).toHaveLength(2)
    expect(Array.from(document.querySelectorAll("page > t")).filter(text => text.textContent === "Ligand")).toHaveLength(3)
    expect(Array.from(document.querySelectorAll("page > t")).filter(text => text.textContent === "Base")).toHaveLength(2)
  })

  it("separates close branch labels while preserving their energy heights", () => {
    const branchContext: ReportExportContext = {
      ...context,
      nodes: [
        context.nodes[0],
        {
          ...context.nodes[1],
          id: "ts-a",
          label: "TS-A",
          position: { x: 80, y: -60 },
        },
        {
          ...context.nodes[1],
          id: "ts-b",
          label: "TS-B",
          position: { x: 80, y: 80 },
        },
        {
          ...context.nodes[0],
          id: "product",
          label: "Product",
          kind: "product",
          position: { x: 280, y: 20 },
        },
      ],
      edges: [
        { id: "edge-a", sourceId: "node-a", targetId: "ts-a", label: "branch a" },
        { id: "edge-b", sourceId: "node-a", targetId: "ts-b", label: "branch b" },
        { id: "edge-a-product", sourceId: "ts-a", targetId: "product", label: "finish a" },
        { id: "edge-b-product", sourceId: "ts-b", targetId: "product", label: "finish b" },
      ],
      rows: [
        context.rows[0],
        { ...context.rows[1], nodeId: "ts-a", label: "TS-A", relative: 4.9 },
        { ...context.rows[1], nodeId: "ts-b", label: "TS-B", relative: 1.5 },
        { ...context.rows[0], nodeId: "product", label: "Product", kind: "product", relative: -10 },
      ],
    }
    const cdxml = buildCdxmlReport(branchContext)
    const tsA = cdxmlTextPosition(cdxml, "TS-A")
    const tsB = cdxmlTextPosition(cdxml, "TS-B")
    const connectors = dashedBondSegments(cdxml)

    expect(tsA).toBeTruthy()
    expect(tsB).toBeTruthy()
    expect(connectors).toHaveLength(4)
    expect(connectors.every(connector => connector.start.x < connector.end.x)).toBe(true)
    expect(Math.abs((tsA?.x ?? 0) - (tsB?.x ?? 0))).toBeGreaterThan(44)
    expect(Math.abs((tsA?.y ?? 0) - (tsB?.y ?? 0))).toBeGreaterThan(8)
    const reactant = cdxmlTextPosition(cdxml, "Reactant <A>")!
    const product = cdxmlTextPosition(cdxml, "Product")!
    expect((tsB!.y - tsA!.y) / (product.y - reactant.y)).toBeCloseTo(3.4 / 10, 2)

    const nearbyBranchEnergies: Record<string, number> = { "node-a": 0, "ts-a": 20, "ts-b": 12, product: -10 }
    const nearbyBranchCdxml = buildCdxmlReport({
      ...branchContext,
      rows: branchContext.rows.map(row => ({
        ...row,
        relative: nearbyBranchEnergies[row.nodeId],
      })),
    })
    const nearbyTsA = cdxmlTextPosition(nearbyBranchCdxml, "TS-A")!
    const nearbyTsB = cdxmlTextPosition(nearbyBranchCdxml, "TS-B")!
    expect(Math.abs(nearbyTsA.x - nearbyTsB.x)).toBeGreaterThan(44)
  })

  it.each([
    "<CDXML><page><fragment id=\"broken\"></page></CDXML>",
    "-INDIGO-\n\n  0  0  0 V3000\nM  END\n",
  ])("identifies the node when its saved CDXML structure is malformed", (manualStructureCdxml) => {
    const badStructureContext: ReportExportContext = {
      ...context,
      nodes: context.nodes.map((node) => (
        node.id === "node-a"
          ? { ...node, manualStructureCdxml }
          : node
      )),
    }

    expect(() => buildCdxmlReport(badStructureContext)).toThrow(`structure fragment for "${context.nodes[0].label}" is not well-formed`)
  })

  it("applies ACS drawing settings without scaling atom labels with molecule size", () => {
    const manualStructureCdxml = `<CDXML LabelSize="10" CaptionSize="12" LineWidth="0.6" BoldWidth="2" HashSpacing="2.4" MarginWidth="1.6" BondLength="20">
      <page id="1"><group id="11"><fragment id="2" BoundingBox="0 0 200 100">
        <n id="3" Element="28" p="100 50" LineWidth="1">
          <t id="4" p="100 50" BoundingBox="95 40 105 53"><s font="1" size="10">Ni</s></t>
        </n>
        <n id="5" Element="7" p="120 50" LabelSize="14">
          <t id="7" p="120 50"><s font="1">N</s></t>
        </n>
        <b id="6" B="3" E="5" Order="1" Display="WedgeBegin"/>
        <t id="8" p="100 80"><s font="1">Caption</s></t>
      </fragment></group></page>
    </CDXML>`
    const cdxml = buildCdxmlReport({
      ...context,
      nodes: context.nodes.map((node) => node.id === "node-a" ? { ...node, manualStructureCdxml } : node),
    })
    const document = parseCdxml(cdxml)
    const metal = document.querySelector('n[Element="28"]')!
    const fragment = metal.parentElement!
    const label = metal.querySelector("s")!
    const bond = fragment.querySelector("b")!
    const nitrogen = fragment.querySelector('n[Element="7"]')!
    const caption = Array.from(fragment.querySelectorAll("t")).find((text) => text.textContent === "Caption")!

    expect(Number(label.getAttribute("size"))).toBe(10)
    expect(Number(nitrogen.querySelector("s")!.getAttribute("size"))).toBe(10)
    expect(Number(caption.querySelector("s")!.getAttribute("size"))).toBe(10)
    const root = document.documentElement
    expect(root.getAttribute("LineWidth")).toBe("0.6")
    expect(root.getAttribute("BoldWidth")).toBe("2")
    expect(root.getAttribute("HashSpacing")).toBe("2.5")
    expect(root.getAttribute("MarginWidth")).toBe("1.6")
    expect(root.getAttribute("BondLength")).toBe("14.4")
    expect(fragment.querySelector("[LabelSize], [LineWidth], [BoldWidth], [BondLength]")).toBeNull()
    const metalPosition = metal.getAttribute("p")!.split(" ").map(Number)
    const nitrogenPosition = nitrogen.getAttribute("p")!.split(" ").map(Number)
    expect(Math.hypot(nitrogenPosition[0] - metalPosition[0], nitrogenPosition[1] - metalPosition[1])).toBeCloseTo(14.4)
    expect(fragment.querySelector("[CaptionSize][LineWidth]")).toBeNull()
    expect(fragment.parentElement!.getAttribute("LabelSize")).toBeNull()
    expect(fragment.getAttribute("LabelSize")).toBeNull()
    expect(fragment.getAttribute("LineWidth")).toBeNull()
    expect(bond.getAttribute("Display")).toBe("WedgeBegin")
    expect(allCdxmlBondRefsExist(cdxml)).toBe(true)
  })

  it("normalizes visible abbreviation bonds without counting their hidden fragment coordinates", () => {
    const manualStructureCdxml = `<CDXML LabelSize="10">
      <page id="1"><fragment id="2" BoundingBox="0 0 100 60">
        <n id="3" p="10 10" NodeType="Nickname">
          <fragment id="4">
            <n id="5" p="1000 1000" NodeType="ExternalConnectionPoint"/>
            <n id="6" p="1300 1000"/>
            <b id="7" B="5" E="6" Order="1"/>
          </fragment>
          <t p="10 10" BoundingBox="10 0 22 12"><s size="10">Ph</s></t>
        </n>
        <n id="8" p="24 10"/>
        <b id="9" B="3" E="8" Order="1"/>
      </fragment></page>
    </CDXML>`
    const cdxml = buildCdxmlReport({
      ...context,
      nodes: context.nodes.map((node) => node.id === "node-a" ? { ...node, manualStructureCdxml } : node),
    })
    const document = parseCdxml(cdxml)
    const abbreviation = document.querySelector('n[NodeType="Nickname"]')!
    const label = abbreviation.querySelector("s")!
    const hiddenFragment = abbreviation.querySelector("fragment")!
    const visibleAtoms = Array.from(abbreviation.parentElement!.children).filter((child) => child.tagName === "n")
    const visiblePoints = visibleAtoms.map((atom) => atom.getAttribute("p")!.split(" ").map(Number))

    expect(Number(label.getAttribute("size"))).toBe(10)
    expect(visiblePoints[1][0] - visiblePoints[0][0]).toBeCloseTo(14.4)
    expect(hiddenFragment.querySelectorAll("n")).toHaveLength(2)
    expect(hiddenFragment.querySelectorAll("b")).toHaveLength(1)
    expect(allCdxmlBondRefsExist(cdxml)).toBe(true)
  })

  it("positions Indigo abbreviation nodes and labels at their attachment atom", () => {
    const manualStructureCdxml = `<CDXML BondLength="30"><page><fragment id="1">
      <n id="2" NodeType="Fragment"><fragment id="3">
        <n id="4" p="30 0"/><n id="5" NodeType="ExternalConnectionPoint"/>
        <n id="6" p="60 0"/><b id="7" B="4" E="6"/><b id="8" B="5" E="4"/>
      </fragment><t><s>Ph</s></t></n>
      <n id="9" p="0 0"/><b id="10" B="9" E="2"/>
    </fragment></page></CDXML>`
    const document = parseCdxml(buildCdxmlReport({
      ...context,
      nodes: context.nodes.map((node) => ({ ...node, manualStructureCdxml })),
    }))
    const abbreviations = Array.from(document.querySelectorAll('n[NodeType="Fragment"]'))
    expect(abbreviations).toHaveLength(2)
    const positions = abbreviations.map((abbreviation) => {
      const p = abbreviation.getAttribute("p")
      expect(p).not.toBeNull()
      expect(abbreviation.querySelector("t")!.getAttribute("p")).toBe(p)
      expect(abbreviation.querySelector('fragment > n:not([NodeType])')!.getAttribute("p")).toBe(p)
      const [x, y] = p!.split(" ").map(Number)
      const neighbor = Array.from(abbreviation.parentElement!.children).find((child) => (
        child.tagName === "n" && child !== abbreviation
      ))!
      const [nx, ny] = neighbor.getAttribute("p")!.split(" ").map(Number)
      expect(Math.hypot(x - nx, y - ny)).toBeCloseTo(14.4, 1)
      return x
    })
    expect(Math.abs(positions[1] - positions[0])).toBeLessThan(14.4)
    const abbreviationRows = Array.from(document.querySelectorAll('n[NodeType="Fragment"]'))
      .map(abbreviation => abbreviation.getAttribute("p")!.split(" ").map(Number))
    expect(Math.abs(abbreviationRows[1][1] - abbreviationRows[0][1])).toBeGreaterThan(40)
    expect(allCdxmlBondRefsExist(new XMLSerializer().serializeToString(document))).toBe(true)
  })

  it("keeps large main and participant structures separated around the compact profile", () => {
    const chain = (count: number, length: number) => `<CDXML BondLength="${length}"><page><fragment id="1">
      ${Array.from({ length: count }, (_, index) => `<n id="${index + 2}" p="${index * length} 0" Element="8"><t p="${index * length} 0"><s size="8">O</s></t></n>`).join("")}
      ${Array.from({ length: count - 1 }, (_, index) => `<b id="${count + index + 2}" B="${index + 2}" E="${index + 3}"/>`).join("")}
    </fragment></page></CDXML>`
    const cdxml = buildCdxmlReport({
      ...context,
      nodes: [
        { ...context.nodes[0], manualStructureCdxml: chain(30, 30) },
        { ...context.nodes[1], manualStructureCdxml: chain(40, 60) },
        { ...context.nodes[0], id: "side", label: "Side", pathRole: "participant", manualStructureCdxml: chain(3, 15) },
      ],
      edges: [...context.edges, { id: "side-edge", sourceId: "side", targetId: "node-ts", stepRole: "addition", pathEdgeId: "edge-a-ts", label: "addition" }],
    })
    const document = parseCdxml(cdxml)
    const molecules = Array.from(document.querySelectorAll("page > fragment")).filter((fragment) => fragment.querySelector('n[Element="8"]'))
    expect(molecules).toHaveLength(3)
    const structures = molecules.map((fragment) => {
      const points = Array.from(fragment.querySelectorAll('n[Element="8"]')).map((atom) => atom.getAttribute("p")!.split(" ").map(Number))
      for (let index = 1; index < points.length; index += 1) {
        expect(points[index][0] - points[index - 1][0]).toBeCloseTo(14.4, 1)
      }
      return {
        count: points.length,
        minX: Math.min(...points.map(([x]) => x)),
        maxX: Math.max(...points.map(([x]) => x)),
        minY: Math.min(...points.map(([, y]) => y)),
        maxY: Math.max(...points.map(([, y]) => y)),
      }
    })
    const reactant = structures.find((structure) => structure.count === 30)!
    const transition = structures.find((structure) => structure.count === 40)!
    const participant = structures.find((structure) => structure.count === 3)!
    const profileY = Array.from(document.querySelectorAll('page > fragment > b[Display="Bold"]')).map(bond => (
      Number(document.querySelector(`n[id="${bond.getAttribute("B")}"]`)!.getAttribute("p")!.split(" ")[1])
    ))
    const captionY = (label: string) => Number(Array.from(document.querySelectorAll("page > t"))
      .filter(text => text.textContent === label).at(-1)!.getAttribute("p")!.split(" ")[1])

    expect(transition.maxY).toBeLessThan(Math.min(...profileY))
    expect(participant.maxY).toBeLessThan(Math.min(...profileY))
    expect(reactant.minY).toBeGreaterThan(Math.max(...profileY))
    expect(captionY("Side")).toBeLessThan(Math.min(...profileY))
    expect(captionY("TS & B")).toBeLessThan(Math.min(...profileY))
    expect(transition.maxX + 8 < participant.minX || participant.maxX + 8 < transition.minX).toBe(true)
    expect(document.querySelectorAll("arrow")).toHaveLength(1)
    expect(Array.from(document.querySelectorAll("s")).every((run) => run.getAttribute("size") === "10")).toBe(true)
  })

  it("hides absolute stereo annotations while retaining stereocenters, groups and wedge bonds", () => {
    const manualStructureCdxml = `<CDXML ShowAtomEnhancedStereo="yes"><page><fragment id="1">
      <n id="2" p="0 0" Geometry="Tetrahedral" EnhancedStereoType="Absolute" ShowAtomEnhancedStereo="yes"/>
      <n id="3" p="30 0" EnhancedStereoType="And" EnhancedStereoGroupNum="1"/>
      <b id="4" B="2" E="3" Display="WedgeBegin"/>
    </fragment><graphic GraphicType="Symbol" SymbolType="Absolute" BoundingBox="1000 1000 1000 1000">
      <t p="1000 1000"><s>Chiral</s></t>
    </graphic></page></CDXML>`
    const document = parseCdxml(buildCdxmlReport({
      ...context,
      nodes: context.nodes.map((node) => ({ ...node, manualStructureCdxml })),
    }))
    expect(document.documentElement.getAttribute("ShowAtomEnhancedStereo")).toBe("no")
    expect(document.querySelectorAll('n[EnhancedStereoType="Absolute"]')).toHaveLength(2)
    expect(document.querySelectorAll('n[EnhancedStereoType="And"][EnhancedStereoGroupNum="1"]')).toHaveLength(2)
    expect(document.querySelectorAll('b[Display="WedgeBegin"]')).toHaveLength(2)
    expect(document.querySelectorAll('n[ShowAtomEnhancedStereo="yes"]')).toHaveLength(0)
    expect(document.querySelectorAll('graphic[SymbolType="Absolute"]')).toHaveLength(0)
    expect(Number(document.documentElement.getAttribute("BoundingBox")!.split(" ")[2])).toBeLessThan(1500)
  })

  it("preflights duplicate ids and missing bond endpoints", () => {
    const duplicateIds = `<CDXML LabelFont="148" CaptionFont="683" color="0" bgcolor="1">
      <colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/></colortable>
      <fonttable><font id="148" name="Arial"/><font id="683" name="Times New Roman"/></fonttable>
      <page id="1"><fragment id="2"><n id="3" p="0 0"/><n id="3" p="10 0"/><b id="4" B="3" E="3"/></fragment></page>
    </CDXML>`
    const missingEndpoint = `<CDXML LabelFont="148" CaptionFont="683" color="0" bgcolor="1">
      <colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/></colortable>
      <fonttable><font id="148" name="Arial"/><font id="683" name="Times New Roman"/></fonttable>
      <page id="1"><fragment id="2"><n id="3" p="0 0"/><b id="4" B="3" E="404"/></fragment></page>
    </CDXML>`

    expect(() => preflightChemDrawCdxml(duplicateIds)).toThrow(/duplicate id 3/)
    expect(() => preflightChemDrawCdxml(missingEndpoint)).toThrow(/missing end node 404/)
  })

  it("links the two energy sheets with numeric inputs, formula results and a single changeable conversion factor", () => {
    const { workbook, relative, absolute } = readWorkbook(nodes, edges)
    expect(Array.from(workbook.querySelectorAll("sheet"), sheet => sheet.getAttribute("name")))
      .toEqual(["Energy Table Relative", "Energy Table Absolute"])
    expect(absolute("A3", "t")).toBe("Reactant <A>")
    expect(Number(absolute("B1"))).toBe(kcalPerHartree)
    expect(relative("B1", "f")).toContain("'Energy Table Absolute'!$B$1")
    expect(absolute("H4", "f")).toContain("F4+O4")
    expect(absolute("N4", "f")).toContain("H4-C4+J4")
    expect(absolute("N3", "f")).toBeUndefined()
    expect(Number(absolute("N3"))).toBe(-100.01)
    expect(relative("B4")).toBe("TS & B - Reactant <A>")
    expect(relative("C4", "f")).toContain("'Energy Table Absolute'!C4-'Energy Table Absolute'!C3")
    expect(relative("D4", "f")).toContain("C4*$B$1")
    expect(relative("N4", "f")).toContain("'Energy Table Absolute'!N4-'Energy Table Absolute'!N3")
    expect(relative("M4", "f")).toContain("N4*$B$1")
    expect(Number(relative("M4"))).toBeCloseTo(0.04 * kcalPerHartree, 8)
  })

  it("tracks repeated names, stoichiometry, additions, releases and a moved zero by absolute row", () => {
    const path: ReportExportContext["nodes"] = [
      { ...nodes[0], label: "Rh" }, nodes[1],
      { ...nodes[0], id: "a", label: "B", pathRole: "participant", coefficient: 0.5 },
      { ...nodes[0], id: "b", label: "Rh", pathRole: "participant" },
    ]
    const links: ReportExportContext["edges"] = [
      ...edges,
      { id: "in", sourceId: "a", targetId: "node-ts", label: "", stepRole: "addition", pathEdgeId: edges[0].id },
      { id: "out", sourceId: "node-ts", targetId: "b", label: "", stepRole: "release", pathEdgeId: edges[0].id },
    ]
    const { relative } = readWorkbook(path, links)
    expect(relative("B4")).toBe("TS & B + Rh [A6] - Rh [A3] - 0.5 B")
    expect(relative("B4", "f")).toContain("ROW('Energy Table Absolute'!A6)")
    expect(relative("C4", "f")).toContain("'Energy Table Absolute'!C5+'Energy Table Absolute'!C6-'Energy Table Absolute'!C3-0.5*'Energy Table Absolute'!C4")
    expect(relative("A5")).toBeUndefined()
    path[1] = { ...path[1], energyReference: true }
    const moved = readWorkbook(path, links).relative
    expect(moved("B4", "t")).toBe("Reference")
    expect(Number(moved("C3"))).toBeCloseTo(-Number(relative("C4")), 9)
    expect(moved("C4")).toBe("0")
  })

  it("keeps missing energies blank until supplied, preserves zero and converts kcal/mol inputs", () => {
    const { relative, absolute } = readWorkbook([
      { ...nodes[0], energyTable: undefined, energyGas: 0 },
      { ...nodes[1], energyTable: undefined, energyUnit: "kcal/mol", energyGas: kcalPerHartree },
    ], edges)
    expect(absolute("C3")).toBe("0")
    expect(absolute("C4", "f")).toContain("D4/$B$1")
    expect(relative("C4")).toBe("1")
    expect(absolute("N4", "f")).toContain("COUNT(H4,C4,J4)=3")
    expect(relative("N4")).toBe("")
    expect(relative("M4", "f")).toContain("COUNT(N4,$B$1)=2")
    expect(relative("M4")).toBe("")
  })

  it("spaces coincident product names on separate rows and uses the selected gas energy unit", () => {
    const svg = buildReportSvg({
      ...context,
      nodes: [...nodes, { ...nodes[1], id: "other", label: "Long product name" }],
      edges: [...edges, { ...edges[0], id: "branch", targetId: "other" }],
      energyDisplayOptions: { energySource: "gas", outputUnit: "kj/mol", decimalPlaces: 2 },
    }, (text, size) => text.length * size)
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
    expect(doc.documentElement.textContent).toContain("ΔEgas (kJ/mol)")
    expect(doc.documentElement.textContent).toContain("Reactant <A>")
    expect(doc.documentElement.textContent).toContain((0.02 * kcalPerHartree * 4.184).toFixed(2))
    const names = Array.from(doc.querySelectorAll("text")).filter(text => ["TS & B", "Long product name"].includes(text.textContent!))
    expect(names).toHaveLength(2)
    expect(Math.abs(Number(names[0].getAttribute("y")) - Number(names[1].getAttribute("y")))).toBeGreaterThan(16)
  })
})

function readWorkbook(nodes: ReportExportContext["nodes"], edges: ReportExportContext["edges"]) {
  const rows = energyTableRows(nodes, defaultEnergyDisplayOptions, edges)
  const files = unzipSync(buildXlsxWorkbook({ ...context, nodes, edges, rows }))
  const parse = (path: string) => new DOMParser().parseFromString(strFromU8(files[path]), "application/xml")
  const sheet = (id: number) => {
    const doc = parse(`xl/worksheets/sheet${id}.xml`)
    return (address: string, tag = "v") => doc.querySelector(`c[r="${address}"] ${tag}`)?.textContent
  }
  return { workbook: parse("xl/workbook.xml"), relative: sheet(1), absolute: sheet(2) }
}

function parseCdxml(cdxml: string): XMLDocument {
  return new DOMParser().parseFromString(cdxml, "application/xml")
}

function allCdxmlIdsAreUnique(cdxml: string): boolean {
  const document = parseCdxml(cdxml)
  const seen = new Set<string>()
  for (const element of Array.from(document.querySelectorAll("[id]"))) {
    const id = element.getAttribute("id")
    if (!id) continue
    if (seen.has(id)) return false
    seen.add(id)
  }
  return true
}

function allCdxmlBondRefsExist(cdxml: string): boolean {
  const document = parseCdxml(cdxml)
  const ids = new Set(Array.from(document.querySelectorAll("[id]")).map((element) => element.getAttribute("id")).filter(Boolean))
  return Array.from(document.getElementsByTagName("b")).every((bond) => (
    ids.has(bond.getAttribute("B"))
    && ids.has(bond.getAttribute("E"))
  ))
}

function cdxmlTextPosition(cdxml: string, value: string): { x: number; y: number } | null {
  const document = parseCdxml(cdxml)
  const text = Array.from(document.getElementsByTagName("t")).find((item) => item.textContent === value)
  const point = text?.getAttribute("p")
  if (!point) return null
  const [x, y] = point.split(/\s+/).map(Number)
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
}

function dashedBondSegments(cdxml: string): Array<{ start: { x: number; y: number }; end: { x: number; y: number } }> {
  return bondSegments(cdxml, "Dash")
}

function segmentsCross(a: ReturnType<typeof bondSegments>[number], b: ReturnType<typeof bondSegments>[number]): boolean {
  const side = ({ start, end }: typeof a, point: typeof a.start) => (
    (end.x - start.x) * (point.y - start.y) - (end.y - start.y) * (point.x - start.x)
  )
  return side(a, b.start) * side(a, b.end) < -0.01 && side(b, a.start) * side(b, a.end) < -0.01
}

function bondSegments(cdxml: string, display: string): Array<{ start: { x: number; y: number }; end: { x: number; y: number } }> {
  const document = parseCdxml(cdxml)
  const nodeById = new Map(
    Array.from(document.getElementsByTagName("n"))
      .map((node) => [node.getAttribute("id"), node.getAttribute("p")] as const)
      .filter((entry): entry is [string, string] => Boolean(entry[0] && entry[1])),
  )
  return Array.from(document.getElementsByTagName("b"))
    .filter((bond) => bond.getAttribute("Display") === display)
    .flatMap((bond) => {
      const beginId = bond.getAttribute("B")
      const endId = bond.getAttribute("E")
      const begin = beginId ? nodeById.get(beginId) : undefined
      const end = endId ? nodeById.get(endId) : undefined
      if (!begin || !end) return []
      const [x1, y1] = begin.split(/\s+/).map(Number)
      const [x2, y2] = end.split(/\s+/).map(Number)
      if (![x1, y1, x2, y2].every(Number.isFinite)) return []
      return [{ start: { x: x1, y: y1 }, end: { x: x2, y: y2 } }]
    })
}
