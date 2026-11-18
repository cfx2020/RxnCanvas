import {
  buildCdxmlReport,
  buildReportSvg,
  buildXlsxWorkbook,
  createReportArtifact,
  defaultReportExportOptions,
  reportExportFormats,
  type ReportExportContext,
} from "./reportExports"
import { preflightChemDrawCdxml } from "./chemdrawCdxmlComposer"

const context: ReportExportContext = {
  projectLabel: "Diels-Alder Study",
  basename: "Main Route",
  title: "Reaction path report",
  files: [
    { id: "file-a", name: "gaussian.log", kind: "Gaussian", size: 4800, status: "parsed" },
  ],
  nodes: [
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
      position: { x: 90, y: -30 },
    },
  ],
  edges: [
    { id: "edge-a-ts", sourceId: "node-a", targetId: "node-ts", label: "step" },
  ],
  rows: [
    {
      nodeId: "node-a",
      label: "Reactant <A>",
      kind: "reactant",
      formula: "C4H6",
      charge: 0,
      spinMultiplicity: 1,
      gas: -100,
      solution: -100.01,
      energyUnit: "hartree",
      energyTable: {
        egasHartree: -100,
        gasBasisFunctions: 120,
        ggasHartree: -99.9,
        ggas1mHartree: -99.899,
        esolHartree: -100.02,
        solBasisFunctions: 120,
        gsolHartree: -100.01,
      },
      relativeEnergyTable: {
        egasHartree: 0,
        gasBasisFunctions: 0,
        ggasHartree: 0,
        ggas1mHartree: 0,
        esolHartree: 0,
        solBasisFunctions: 0,
        gsolHartree: 0,
      },
      relative: 0,
      showInRelativeTable: true,
    },
    {
      nodeId: "node-ts",
      label: "TS & B",
      kind: "transition",
      formula: "C8H8",
      charge: 0,
      spinMultiplicity: 1,
      gas: -99.98,
      solution: -99.97,
      energyUnit: "hartree",
      energyTable: {
        egasHartree: -99.98,
        gasBasisFunctions: 180,
        ggasHartree: -99.95,
        ggas1mHartree: -99.949,
        esolHartree: -99.99,
        solBasisFunctions: 180,
        gsolHartree: -99.97,
      },
      relativeEnergyTable: {
        egasHartree: 0.02,
        gasBasisFunctions: 60,
        ggasHartree: -0.05,
        ggas1mHartree: -0.05,
        esolHartree: 0.03,
        solBasisFunctions: 60,
        gsolHartree: 0.04,
      },
      relative: 25.1,
      showInRelativeTable: true,
    },
  ],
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
    expect(() => preflightChemDrawCdxml(cdxml)).not.toThrow()
    expect(allCdxmlIdsAreUnique(cdxml)).toBe(true)
    expect(allCdxmlBondRefsExist(cdxml)).toBe(true)
    for (const length of boldBondLengths(cdxml)) expect(length).toBeCloseTo(14.4)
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
  })

  it("leaves gaps in sloping profile connectors around compact captions", () => {
    const cdxml = buildCdxmlReport(context)
    const document = parseCdxml(cdxml)
    const captions = Array.from(document.querySelectorAll("page > t")).map((text) => (
      text.getAttribute("BoundingBox")!.split(" ").map(Number)
    ))
    for (const { start, end } of dashedBondSegments(cdxml)) {
      for (let step = 0; step <= 100; step += 1) {
        const x = start.x + (end.x - start.x) * step / 100
        const y = start.y + (end.y - start.y) * step / 100
        expect(captions.some(([left, top, right, bottom]) => (
          x > left + 0.1 && x < right - 0.1 && y > top + 0.1 && y < bottom - 0.1
        ))).toBe(false)
      }
    }
    expect(dashedBondSegments(cdxml).length).toBeGreaterThan(0)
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
    for (const [index, molecule] of molecules.entries()) {
      expect(molecule.querySelectorAll("n")).toHaveLength(3)
      expect(molecule.querySelectorAll("b")).toHaveLength(2)
      expect(molecule.querySelector('n[Element="35"]')!.getAttribute("Charge")).toBe("-1")
      expect(molecule.querySelectorAll('b[Display="Dash"]')).toHaveLength(1)
      expect(molecule.querySelectorAll('b[Display="WedgeBegin"]')).toHaveLength(1)
      for (const atom of molecule.querySelectorAll("n")) {
        const [x, y] = atom.getAttribute("p")!.split(" ").map(Number)
        if (index === 0) expect(x).toBeLessThan(left)
        else {
          expect(x).toBeGreaterThan(left)
          expect(x).toBeLessThan(right)
          expect(y).toBeGreaterThan(top)
          expect(y).toBeLessThan(bottom)
        }
      }
    }
    const dagger = cdxmlTextPosition(cdxml, "\u2021")!
    expect(dagger.x).toBeGreaterThan(right)
    expect(dagger.y).toBeLessThanOrEqual(top + 3)
    const pageBounds = document.querySelector("page")!.getAttribute("BoundingBox")!.split(" ").map(Number)
    expect(right).toBeLessThan(pageBounds[2])
    expect(bottom).toBeLessThan(pageBounds[3])
    expect(() => preflightChemDrawCdxml(cdxml)).not.toThrow()
  })

  it("renders side species terms with curved ChemDraw arrows", () => {
    const sideContext: ReportExportContext = {
      ...context,
      nodes: [
        ...context.nodes,
        {
          id: "node-product",
          label: "Product",
          formula: "C8H8",
          kind: "product",
          method: "dft",
          solvent: "gas",
          energyGas: null,
          energySolution: null,
          energyUnit: "hartree",
          position: { x: 320, y: 30 },
        },
        {
          id: "ligand",
          label: "L",
          formula: "L",
          kind: "intermediate",
          pathRole: "participant",
          method: "dft",
          solvent: "gas",
          energyGas: null,
          energySolution: null,
          energyUnit: "hartree",
          position: { x: 20, y: -120 },
        },
        {
          id: "n2",
          label: "N2",
          formula: "N2",
          kind: "intermediate",
          pathRole: "participant",
          method: "dft",
          solvent: "gas",
          energyGas: null,
          energySolution: null,
          energyUnit: "hartree",
          position: { x: 180, y: 120 },
        },
        {
          ...context.nodes[0],
          id: "ligand-2",
          label: "L2",
          pathRole: "participant",
          manualStructureCdxml: undefined,
        },
      ],
      edges: [
        ...context.edges,
        { id: "edge-ts-product", sourceId: "node-ts", targetId: "node-product", label: "step" },
        { id: "edge-l-ts", sourceId: "ligand", targetId: "node-ts", label: "addition", stepRole: "addition", pathEdgeId: "edge-a-ts" },
        { id: "edge-l2-ts", sourceId: "ligand-2", targetId: "node-ts", label: "addition", stepRole: "addition", pathEdgeId: "edge-a-ts" },
        { id: "edge-ts-n2", sourceId: "node-ts", targetId: "n2", label: "release", stepRole: "release", pathEdgeId: "edge-ts-product" },
      ],
      rows: [
        ...context.rows,
        {
          nodeId: "node-product",
          label: "Product",
          kind: "product",
          formula: "C8H8",
          gas: null,
          solution: null,
          energyUnit: "hartree",
          relative: -5,
          showInRelativeTable: true,
        },
      ],
    }
    const cdxml = buildCdxmlReport(sideContext)

    expect(cdxml).toContain("GraphicType=\"Arc\"")
    expect(cdxml).toContain("<arrow")
    expect(cdxml).toContain(">L<")
    expect(cdxml).toContain(">N2<")
    const arrows = cdxmlArrows(cdxml)
    const dashedSegments = dashedBondSegments(cdxml)
    expect(arrows.length).toBeGreaterThanOrEqual(2)
    expect(arrows.every((arrow) => dashedSegments.some((segment) => distancePointToSegment(arrow.center, segment) < 0.6))).toBe(true)
    const additionLabel = cdxmlTextPosition(cdxml, "L")
    const secondAdditionLabel = cdxmlTextPosition(cdxml, "L2")!
    expect(Math.abs(additionLabel!.x - secondAdditionLabel.x) >= 82
      || Math.abs(additionLabel!.y - secondAdditionLabel.y) >= 24).toBe(true)
    const releaseLabel = cdxmlTextPosition(cdxml, "N2")
    const additionArrow = nearestArrow(additionLabel, arrows)
    const releaseArrow = nearestArrow(releaseLabel, arrows)
    expect(distance(additionLabel, additionArrow.tail)).toBeLessThan(distance(additionLabel, additionArrow.head))
    expect(distance(releaseLabel, releaseArrow.head)).toBeLessThan(distance(releaseLabel, releaseArrow.tail))
    expect(() => preflightChemDrawCdxml(cdxml)).not.toThrow()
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

    expect(tsA).toBeTruthy()
    expect(tsB).toBeTruthy()
    expect(Math.abs((tsA?.x ?? 0) - (tsB?.x ?? 0))).toBeGreaterThanOrEqual(128)
    expect(Math.abs((tsA?.y ?? 0) - (tsB?.y ?? 0))).toBeGreaterThan(8)
    const reactant = cdxmlTextPosition(cdxml, "Reactant <A>")!
    const product = cdxmlTextPosition(cdxml, "Product")!
    expect((tsB!.y - tsA!.y) / (product.y - reactant.y)).toBeCloseTo(3.4 / 10, 2)
    expect(() => preflightChemDrawCdxml(cdxml)).not.toThrow()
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
    expect(positions[1] - positions[0]).toBeGreaterThan(128)
    expect(allCdxmlBondRefsExist(new XMLSerializer().serializeToString(document))).toBe(true)
  })

  it("keeps main and side species at the same bond scale and allocates space for large structures", () => {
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
    const bounds = molecules.map((fragment) => {
      const points = Array.from(fragment.querySelectorAll("n")).map((atom) => atom.getAttribute("p")!.split(" ").map(Number))
      for (let index = 1; index < points.length; index += 1) {
        expect(points[index][0] - points[index - 1][0]).toBeCloseTo(14.4, 1)
      }
      return { minX: points[0][0], maxX: points.at(-1)![0], y: points[0][1] }
    })
    expect(bounds[1].minX - bounds[0].maxX).toBeGreaterThan(24)
    expect(bounds.slice(0, 2).every((other) => bounds[2].maxX + 10 < other.minX
      || bounds[2].minX - 10 > other.maxX || Math.abs(bounds[2].y - other.y) > 24)).toBe(true)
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

  it("builds a minimal valid XLSX zip package", () => {
    const workbook = buildXlsxWorkbook(context)
    const decoded = new TextDecoder().decode(workbook)

    expect(Array.from(workbook.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04])
    expect(decoded).toContain("xl/workbook.xml")
    expect(decoded).toContain("Energy Table Relative")
    expect(decoded).toContain("Energy Table Absolute")
    expect(decoded).toContain("Import Files")
    expect(decoded).toContain("Export Metadata")
    expect(decoded).toContain("ΔEgas(Eh)")
    expect(decoded).toContain("Charge / Mult.")
    expect(decoded).toContain("Basisgas")
    expect(decoded).toContain("ΔEgas")
    expect(decoded).not.toContain("Formula")
    expect(decoded).not.toContain("*627.5095")
    expect(decoded).toContain("Reactant &lt;A&gt;")
    expect(decoded).toContain("rxncanvas-renderer-xlsx-v1")
  })

  it("builds report SVG and PNG artifacts", async () => {
    const svg = buildReportSvg(context)
    const png = await createReportArtifact("png", context)

    expect(svg).toContain("<svg")
    expect(svg).toContain("Reaction path report")
    expect(svg).toContain("relative energy diagram")
    expect(png.fileName).toBe("main-route.png")
    expect(png.mimeType).toBe("image/png")
    expect(png.data).toBeInstanceOf(Uint8Array)
    expect(Array.from((png.data as Uint8Array).slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  })
})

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

function boldBondLengths(cdxml: string): number[] {
  const document = parseCdxml(cdxml)
  const nodeById = new Map(
    Array.from(document.getElementsByTagName("n"))
      .map((node) => [node.getAttribute("id"), node.getAttribute("p")] as const)
      .filter((entry): entry is [string, string] => Boolean(entry[0] && entry[1])),
  )
  return Array.from(document.getElementsByTagName("b"))
    .filter((bond) => bond.getAttribute("Display") === "Bold")
    .map((bond) => {
      const beginId = bond.getAttribute("B")
      const endId = bond.getAttribute("E")
      const begin = beginId ? nodeById.get(beginId) : undefined
      const end = endId ? nodeById.get(endId) : undefined
      if (!begin || !end) return Number.POSITIVE_INFINITY
      const [x1, y1] = begin.split(/\s+/).map(Number)
      const [x2, y2] = end.split(/\s+/).map(Number)
      return Math.hypot(x2 - x1, y2 - y1)
    })
}

function cdxmlTextPosition(cdxml: string, value: string): { x: number; y: number } | null {
  const document = parseCdxml(cdxml)
  const text = Array.from(document.getElementsByTagName("t")).find((item) => item.textContent === value)
  const point = text?.getAttribute("p")
  if (!point) return null
  const [x, y] = point.split(/\s+/).map(Number)
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
}

function cdxmlArrows(cdxml: string): Array<{ center: { x: number; y: number }; tail: { x: number; y: number }; head: { x: number; y: number } }> {
  const document = parseCdxml(cdxml)
  return Array.from(document.getElementsByTagName("arrow")).flatMap((arrow) => {
    const center = cdxmlPoint3D(arrow.getAttribute("Center3D"))
    const tail = cdxmlPoint3D(arrow.getAttribute("Tail3D"))
    const head = cdxmlPoint3D(arrow.getAttribute("Head3D"))
    return center && tail && head ? [{ center, tail, head }] : []
  })
}

function dashedBondSegments(cdxml: string): Array<{ start: { x: number; y: number }; end: { x: number; y: number } }> {
  const document = parseCdxml(cdxml)
  const nodeById = new Map(
    Array.from(document.getElementsByTagName("n"))
      .map((node) => [node.getAttribute("id"), node.getAttribute("p")] as const)
      .filter((entry): entry is [string, string] => Boolean(entry[0] && entry[1])),
  )
  return Array.from(document.getElementsByTagName("b"))
    .filter((bond) => bond.getAttribute("Display") === "Dash")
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

function cdxmlPoint3D(value: string | null): { x: number; y: number } | null {
  if (!value) return null
  const [x, y] = value.split(/\s+/).map(Number)
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
}

function nearestArrow(
  point: { x: number; y: number } | null,
  arrows: Array<{ center: { x: number; y: number }; tail: { x: number; y: number }; head: { x: number; y: number } }>,
): { center: { x: number; y: number }; tail: { x: number; y: number }; head: { x: number; y: number } } {
  if (!point || arrows.length === 0) throw new Error("Missing arrow geometry")
  return arrows.reduce((nearest, arrow) => (
    Math.hypot(arrow.center.x - point.x, arrow.center.y - point.y) < Math.hypot(nearest.center.x - point.x, nearest.center.y - point.y)
      ? arrow
      : nearest
  ))
}

function distance(left: { x: number; y: number } | null, right: { x: number; y: number }): number {
  if (!left) return Number.POSITIVE_INFINITY
  return Math.hypot(left.x - right.x, left.y - right.y)
}

function distancePointToSegment(
  point: { x: number; y: number },
  segment: { start: { x: number; y: number }; end: { x: number; y: number } },
): number {
  const dx = segment.end.x - segment.start.x
  const dy = segment.end.y - segment.start.y
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) return Math.hypot(point.x - segment.start.x, point.y - segment.start.y)
  const amount = Math.max(0, Math.min(1, ((point.x - segment.start.x) * dx + (point.y - segment.start.y) * dy) / lengthSquared))
  return Math.hypot(point.x - (segment.start.x + amount * dx), point.y - (segment.start.y + amount * dy))
}
