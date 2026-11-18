import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { preserveCdxmlValences } from "./structureCdxml"

let canvasContext: ReturnType<typeof vi.spyOn>
beforeAll(() => {
  // Paper probes canvas on import; the real MolSerializer needs no rendering.
  canvasContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return { canvas: this, save() {}, restore() {}, clearRect() {} } as unknown as CanvasRenderingContext2D
  })
})
afterAll(() => canvasContext.mockRestore())

const molfile = `
  RxnCanvas        2D

  0  0  0  0  0  0  0  0  0  0  0 V3000
M  V30 BEGIN CTAB
M  V30 COUNTS 2 1 0 0 0
M  V30 BEGIN ATOM
M  V30 1 C 0 0 0 0 VAL=3
M  V30 2 C 1 0 0 0
M  V30 END ATOM
M  V30 BEGIN BOND
M  V30 1 1 1 2
M  V30 END BOND
M  V30 END CTAB
M  END
`

describe("ChemDraw explicit valences", () => {
  it("draws mapped reaction contacts without changing connectivity, charge, or hydrogen count", async () => {
    const mapped = molfile.replace("1 C 0 0 0 0", "1 C 0 0 0 8").replace("2 C 1 0 0 0", "2 C 1 0 0 3")
    const original = '<CDXML><page><fragment id="4"><n id="10" p="0 0"/><n id="11" p="30 0"/><b id="12" B="10" E="11" Order="1"/></fragment></page></CDXML>'
    const result = await preserveCdxmlValences(original, mapped, [{ beginAtomMap: 3, endAtomMap: 8 }])
    const document = new DOMParser().parseFromString(result, "application/xml")
    expect(document.querySelector("b")?.getAttribute("Display")).toBe("Dash")
    expect(document.querySelector("b")?.getAttribute("Order")).toBe("1")
    expect(document.querySelector('n[id="10"]')?.getAttribute("NumHydrogens")).toBe("2")
    expect(document.querySelector("[Charge], [Radical]")).toBeNull()

    const disconnected = mapped.replace("COUNTS 2 1", "COUNTS 2 0").replace("M  V30 1 1 1 2\n", "")
    const graphicResult = await preserveCdxmlValences(original.replace('<b id="12" B="10" E="11" Order="1"/>', ""), disconnected, [{ beginAtomMap: 3, endAtomMap: 8 }])
    const graphicDocument = new DOMParser().parseFromString(graphicResult, "application/xml")
    expect(graphicDocument.querySelectorAll("b")).toHaveLength(0)
    expect(graphicDocument.querySelector('graphic[GraphicType="Line"]')?.getAttribute("LineType")).toBe("Dashed")
    expect(graphicDocument.querySelectorAll("n")).toHaveLength(2)
  })

  it("rejects a lost atom map instead of drawing a reaction contact on another atom", async () => {
    await expect(preserveCdxmlValences(
      '<CDXML><page><fragment><n id="10" p="0 0"/><n id="11" p="30 0"/><b B="10" E="11"/></fragment></page></CDXML>',
      molfile,
      [{ beginAtomMap: 1, endAtomMap: 2 }],
    )).rejects.toThrow("atom mapping")
  })

  it("preserves an underbonded carbon's actual hydrogen count without assigning charge or radical", async () => {
    const result = await preserveCdxmlValences(
      '<CDXML><page><fragment><n id="10"/><n id="11"/><b B="10" E="11" Order="1"/></fragment></page></CDXML>',
      molfile,
    )
    const document = new DOMParser().parseFromString(result, "application/xml")
    expect(document.querySelector('n[id="10"]')?.getAttribute("NumHydrogens")).toBe("2")
    expect(document.querySelector('n[id="11"]')?.hasAttribute("NumHydrogens")).toBe(false)
    expect(document.querySelector("[Charge], [Radical]")).toBeNull()
  })

  it("rejects an unmatched atom graph instead of applying hydrogen counts to different atoms", async () => {
    await expect(preserveCdxmlValences(
      '<CDXML><page><fragment><n id="10"/><n id="11" Element="8"/><b B="10" E="11"/></fragment></page></CDXML>',
      molfile,
    )).rejects.toThrow("atom mapping")
  })

  it("keeps manual R-group labels while preserving neighboring explicit valences", async () => {
    const result = await preserveCdxmlValences(`<CDXML><page><fragment id="4">
      <n id="5"/>
      <n id="6" NodeType="GenericNickname" GenericNickname="A"><t><s>R1</s></t></n>
      <b id="7" B="5" E="6"/>
    </fragment></page></CDXML>`, molfile.replace("2 C 1 0 0 0", "2 R# 1 0 0 0 RGROUPS=(1 1)"))
    const document = new DOMParser().parseFromString(result, "application/xml")
    expect(document.querySelector('n[id="5"]')?.getAttribute("NumHydrogens")).toBe("2")
    expect(document.querySelector('n[id="6"] t')?.textContent).toBe("R1")
    expect(document.querySelector('n[id="6"]')?.hasAttribute("NumHydrogens")).toBe(false)
  })

  it("preserves valences inside and outside a collapsed abbreviation", async () => {
    const abbreviatedMolfile = `
  RxnCanvas        2D

  0  0  0  0  0  0  0  0  0  0  0 V3000
M  V30 BEGIN CTAB
M  V30 COUNTS 3 2 1 0 0
M  V30 BEGIN ATOM
M  V30 1 C 0 0 0 0 VAL=3
M  V30 2 C 1 0 0 0 VAL=3
M  V30 3 C 2 0 0 0
M  V30 END ATOM
M  V30 BEGIN BOND
M  V30 1 1 1 2
M  V30 2 1 2 3
M  V30 END BOND
M  V30 BEGIN SGROUP
M  V30 1 SUP 0 ATOMS=(2 2 3) XBONDS=(1 1) LABEL=Et
M  V30 END SGROUP
M  V30 END CTAB
M  END
`
    const result = await preserveCdxmlValences(`<CDXML><page><fragment id="4">
      <n id="10" NodeType="Fragment"><fragment id="11">
        <n id="6"/><n id="12" NodeType="ExternalConnectionPoint"/><n id="7"/>
        <b id="9" B="6" E="7"/><b id="14" B="12" E="6"/>
      </fragment><t><s>Et</s></t></n>
      <n id="5"/><b id="13" B="5" E="10"/>
    </fragment></page></CDXML>`, abbreviatedMolfile)
    const document = new DOMParser().parseFromString(result, "application/xml")
    expect(document.querySelector('n[id="5"]')?.getAttribute("NumHydrogens")).toBe("2")
    expect(document.querySelector('n[id="6"]')?.getAttribute("NumHydrogens")).toBe("1")
    expect(document.querySelector('n[NodeType="Fragment"] t')?.textContent).toBe("Et")
    expect(document.querySelectorAll('[NodeType][NumHydrogens]')).toHaveLength(0)

    const mappedMolfile = abbreviatedMolfile
      .replace("1 C 0 0 0 0", "1 C 0 0 0 1")
      .replace("2 C 1 0 0 0", "2 C 1 0 0 2")
      .replace("3 C 2 0 0 0", "3 C 2 0 0 3")
    const dashed = await preserveCdxmlValences(result, mappedMolfile, [{ beginAtomMap: 1, endAtomMap: 2 }])
    const dashedDocument = new DOMParser().parseFromString(dashed, "application/xml")
    expect(dashedDocument.querySelector('b[id="13"]')?.getAttribute("Display")).toBe("Dash")
    expect(dashedDocument.querySelector('b[id="14"]')?.hasAttribute("Display")).toBe(false)
    expect(dashedDocument.querySelectorAll("n")).toHaveLength(5)
    const contact = await preserveCdxmlValences(
      result.replace('<n id="5"', '<n p="0 0" id="5"').replace('<n id="7"', '<n p="30 0" id="7"'),
      mappedMolfile, [{ beginAtomMap: 1, endAtomMap: 3 }],
    )
    expect(new DOMParser().parseFromString(contact, "application/xml").querySelector('graphic[LineType="Dashed"]')).not.toBeNull()

    const twoConnections = await preserveCdxmlValences(`<CDXML><page><fragment id="4">
      <n id="10" NodeType="Fragment" BondOrdering="13 15"><fragment id="11" ConnectionOrder="12 16">
        <n id="6"/><n id="12" NodeType="ExternalConnectionPoint"/><n id="16" NodeType="ExternalConnectionPoint"/>
        <b id="14" B="12" E="6"/><b id="17" B="6" E="16"/>
      </fragment><t><s>CH</s></t></n>
      <n id="5"/><n id="7"/><b id="13" B="5" E="10"/><b id="15" B="10" E="7"/>
    </fragment></page></CDXML>`, abbreviatedMolfile.replace("ATOMS=(2 2 3) XBONDS=(1 1) LABEL=Et", "ATOMS=(1 2) XBONDS=(2 1 2) LABEL=CH"))
    const twoConnectionDocument = new DOMParser().parseFromString(twoConnections, "application/xml")
    expect(twoConnectionDocument.querySelector('n[id="5"]')?.getAttribute("NumHydrogens")).toBe("2")
    expect(twoConnectionDocument.querySelector('n[id="6"]')?.getAttribute("NumHydrogens")).toBe("1")
  })
})
