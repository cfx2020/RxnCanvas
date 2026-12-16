import { strToU8, zipSync } from "fflate"
import {
  chargeMultiplicity, energyTermPrefix, energyTablePlainHeaders, kcalPerHartree,
  sortedEnergyTableRows, tableNumberValue, visibleEnergyTableRows,
  type EnergyTableMode, type EnergyTableRow,
} from "../app/energyDisplay"
import type { ReportExportContext } from "./reportExports"
import { xmlAttribute, xmlEscape } from "./reportXml"

const absoluteSheet = "Energy Table Absolute"
const firstDataRow = 3
const absoluteRef = (address: string) => `'${absoluteSheet}'!${address}`

const style = { text: 0, header: 1, input: 2, hartree: 3, kcal: 4, basis: 5, result: 6, label: 7 } as const
type Cell = { value: string | number; style: number; formula?: string } | null
type AbsoluteRow = { n: number; cells: Cell[]; duplicate: boolean }

function text(value: string, format: number = style.text, formula?: string): Cell {
  return { value, style: format, formula }
}

function input(value: number | null | undefined, format: number = style.input): Cell {
  return typeof value === "number" && Number.isFinite(value) ? { value, style: format } : null
}

// Excel treats empty references as zero in arithmetic. A genuine zero is a valid energy.
function calculated(value: number | null, expression: string, refs: string[], format: number = style.hartree): Cell {
  const formula = `IF(COUNT(${refs.join(",")})=${refs.length},${expression},"")`
  return { value: value ?? "", style: format, formula }
}

function kcal(source: Cell, address: string, format: number = style.kcal): Cell {
  const value = typeof source?.value === "number" ? source.value * kcalPerHartree : null
  return calculated(value, `${address}*$B$1`, [address, "$B$1"], format)
}

function absoluteCells(row: EnergyTableRow, n: number): Cell[] {
  const table = row.energyTable
  const gasEh = tableNumberValue(row, "egasHartree", "absolute")
  const gasKcal = gasEh == null && row.energyUnit === "kcal/mol" ? input(row.gas) : null
  const egas = typeof gasKcal?.value === "number"
    ? calculated(gasKcal.value / kcalPerHartree, `IF($B$1=0,"",D${n}/$B$1)`, [`D${n}`, "$B$1"])
    : input(gasEh)
  const ggas = table?.ggasHartree
  const corrected = table?.ggas1mHartree
  const correction = table?.standardStateCorrectionHartree
  const esol = table?.esolHartree
  const gsol = table?.gsolHartree
  // A separately supplied free energy takes precedence over the composite estimate.
  const standardValue = ggas != null && correction != null ? ggas + correction : null
  const standard = corrected != null && (standardValue == null || Math.abs(corrected - standardValue) > 1e-10)
    ? input(corrected)
    : calculated(standardValue, `F${n}+O${n}`, [`F${n}`, `O${n}`])
  const solutionValue = typeof standard?.value === "number" && typeof egas?.value === "number" && esol != null
    ? standard.value - egas.value + esol : null
  const solution = gsol != null && (solutionValue == null || Math.abs(gsol - solutionValue) > 1e-10)
    ? input(gsol)
    : calculated(solutionValue, `H${n}-C${n}+J${n}`, [`H${n}`, `C${n}`, `J${n}`])
  return [
    text(row.label), text(chargeMultiplicity(row)), egas, gasKcal ?? kcal(egas, `C${n}`),
    input(table?.gasBasisFunctions, style.basis), input(ggas), kcal(input(ggas), `F${n}`),
    standard, kcal(standard, `H${n}`), input(esol), kcal(input(esol), `J${n}`),
    input(table?.solBasisFunctions, style.basis), kcal(solution, `N${n}`, style.result), solution, input(correction),
  ]
}

function relativeCells(row: EnergyTableRow, n: number, absoluteRows: Map<string, AbsoluteRow>): Cell[] {
  const sourceRow = absoluteRows.get(row.nodeId)!
  const terms = row.relativeExpressionTerms.map((term, index) => {
    const source = absoluteRows.get(term.nodeId)
    if (!source) throw new Error(`Missing absolute energy row for ${term.label}.`)
    const prefix = energyTermPrefix(term.coefficient, index)
    const name = absoluteRef(`A${source.n}`)
    const label = prefix + term.label + (source.duplicate ? ` [A${source.n}]` : "")
    const formula = (prefix ? `"${prefix}"&` : "") + name + (source.duplicate ? `&" [A"&ROW(${name})&"]"` : "")
    return { source, coefficient: term.coefficient, label, formula }
  })
  const delta = (column: string, format: number = style.hartree): Cell => {
    if (row.baselineNodeId === null) return null
    const index = column.charCodeAt(0) - 65
    if (!terms.length) {
      const ref = absoluteRef(`${column}${sourceRow.n}`)
      const zero = typeof sourceRow.cells[index]?.value === "number" ? 0 : null
      return calculated(zero, `${ref}-${ref}`, [ref], format)
    }
    const refs = terms.map(term => absoluteRef(`${column}${term.source.n}`))
    const value = terms.reduce<number | null>((sum, term) => {
      const input = term.source.cells[index]?.value
      return sum != null && typeof input === "number" ? sum + term.coefficient * input : null
    }, 0)
    const expression = terms.map(({ coefficient }, i) => {
      const sign = coefficient < 0 ? "-" : (i === 0 ? "" : "+")
      const magnitude = Math.abs(coefficient)
      return `${sign}${magnitude === 1 ? "" : `${magnitude}*`}${refs[i]}`
    }).join("")
    return calculated(value, expression, refs, format)
  }
  const egas = delta("C"), ggas = delta("F"), standard = delta("H"), esol = delta("J"), solution = delta("N")
  const expression = terms.length
    ? text(terms.map(term => term.label).join(" "), style.text, terms.map(term => term.formula).join('&" "&'))
    : text(row.baselineNodeId === null ? "" : "Reference")
  return [
    text(row.label, style.text, absoluteRef(`A${sourceRow.n}`)), expression, egas, kcal(egas, `C${n}`),
    delta("E", style.basis), ggas, kcal(ggas, `F${n}`),
    standard, kcal(standard, `H${n}`), esol, kcal(esol, `J${n}`),
    delta("L", style.basis), kcal(solution, `N${n}`, style.result), solution,
    delta("O"), text(chargeMultiplicity(row), style.text, absoluteRef(`B${sourceRow.n}`)),
  ]
}

export function buildXlsxWorkbook(context: ReportExportContext): Uint8Array {
  const sorted = sortedEnergyTableRows(context.rows, context.nodes, context.edges)
  const labelCounts = new Map<string, number>()
  for (const row of sorted) labelCounts.set(row.label, (labelCounts.get(row.label) ?? 0) + 1)
  const absolute = sorted.map((row, i) => absoluteCells(row, i + firstDataRow))
  const absoluteRows = new Map(sorted.map((row, index) => [row.nodeId, {
    n: index + firstDataRow, cells: absolute[index], duplicate: labelCounts.get(row.label)! > 1,
  }]))
  const relative = visibleEnergyTableRows(sorted, "relative").map((row, i) => relativeCells(row, i + firstDataRow, absoluteRows))
  const sheets = [
    { name: "Energy Table Relative", mode: "relative", rows: relative, path: "xl/worksheets/sheet1.xml" },
    { name: absoluteSheet, mode: "absolute", rows: absolute, path: "xl/worksheets/sheet2.xml" },
  ] as const
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(contentTypesXml(sheets.length)),
    "_rels/.rels": strToU8(packageRelationshipsXml()),
    "docProps/app.xml": strToU8(appPropertiesXml()),
    "docProps/core.xml": strToU8(corePropertiesXml(context)),
    "xl/workbook.xml": strToU8(workbookXml(sheets.map(sheet => sheet.name))),
    "xl/_rels/workbook.xml.rels": strToU8(workbookRelationshipsXml(sheets)),
    "xl/styles.xml": strToU8(stylesXml()),
  }
  for (const sheet of sheets) files[sheet.path] = strToU8(worksheetXml(sheet.rows, sheet.mode))
  return zipSync(files)
}

function worksheetXml(rows: Cell[][], mode: EnergyTableMode): string {
  const relative = mode === "relative"
  const headers = energyTablePlainHeaders(mode)
  headers.push(`${relative ? "Δ" : ""}Gsol(Eh)`, `${relative ? "Δ" : ""}1M correction(Eh)`)
  if (relative) {
    headers.push(headers[1])
    headers[1] = "Relative energy expression"
  }
  const factor = relative
    ? calculated(kcalPerHartree, absoluteRef("$B$1"), [absoluteRef("$B$1")])
    : input(kcalPerHartree)
  const widths = headers.map((header, index) => {
    if (index > 1) return Math.max(header.length + 4, 17)
    const longest = rows.reduce((max, row) => Math.max(max, String(row[index]?.value ?? "").length), header.length)
    return Math.min(80, Math.max(19, longest + 5))
  })
  const data = [[text("1 Eh (kcal/mol)", style.label), factor], headers.map(header => text(header, style.header)), ...rows]
  const body = data.map((cells, index) => {
    const n = index + 1
    const content = cells.map((cell, i) => worksheetCell(cell, `${columnName(i + 1)}${n}`)).join("")
    return `<row r="${n}"${index < 2 ? ' ht="22" customHeight="1"' : ""}>${content}</row>`
  }).join("\n")
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <dimension ref="A1:${columnName(headers.length)}${data.length}"/>
  <sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane xSplit="1" ySplit="2" topLeftCell="B3" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
  <sheetFormatPr defaultRowHeight="16"/>
  <cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join("")}</cols>
  <sheetData>${body}</sheetData>
  <pageMargins left="0.25" right="0.25" top="0.25" bottom="0.25" header="0.1" footer="0.1"/>
  <pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`
}

function worksheetCell(cell: Cell, address: string): string {
  if (!cell) return ""
  if (cell.formula && cell.formula.length > 8192) throw new Error("The reaction expression exceeds Excel's formula limit.")
  const attrs = `r="${address}" s="${cell.style}"`
  const isText = typeof cell.value === "string"
  const value = xmlEscape(String(cell.value))
  if (isText && !cell.formula) return `<c ${attrs} t="inlineStr"><is><t xml:space="preserve">${value}</t></is></c>`
  const formula = cell.formula ? `<f>${xmlEscape(cell.formula)}</f>` : ""
  return `<c ${attrs} t="${isText ? "str" : "n"}">${formula}<v>${value}</v></c>`
}

function stylesXml(): string {
  const format = (numFmtId: number, fontId = 0, fillId = 0, align = "right") =>
    `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="${align}" vertical="center"${align === "left" ? ' wrapText="1"' : ""}/></xf>`
  const font = (color: string, bold = false) => `<font>${bold ? "<b/>" : ""}<sz val="10"/><color rgb="FF${color}"/><name val="Helvetica Neue"/></font>`
  const fill = (color: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="2"><numFmt numFmtId="164" formatCode="0.000000"/><numFmt numFmtId="165" formatCode="#,##0.00"/></numFmts>
  <fonts count="3">${font("1D3347")}${font("1D3347", true)}${font("185B9B")}</fonts>
  <fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill("E6EEF5")}${fill("FFF9E8")}${fill("EAF5F1")}</fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="8">
    ${format(0, 0, 0, "left")}${format(0, 1, 2, "center")}${format(164, 2, 3)}${format(164)}
    ${format(165)}${format(0)}${format(165, 1, 4)}${format(0, 1, 0, "left")}
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`
}

function contentTypesXml(sheetCount: number): string {
  const sheetOverrides = Array.from({ length: sheetCount }, (_, index) =>
    `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join("")
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
  ${sheetOverrides}
</Types>`
}

function packageRelationshipsXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`
}

function workbookXml(sheetNames: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheetNames.map((name, index) => `<sheet name="${xmlAttribute(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("\n    ")}
  </sheets>
  <calcPr calcMode="auto" fullCalcOnLoad="1"/>
</workbook>`
}

function workbookRelationshipsXml(sheets: readonly { path: string }[]): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets.map((sheet, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${sheet.path.replace(/^xl\//, "")}"/>`).join("\n  ")}
  <Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
}

function appPropertiesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
  <Application>RxnCanvas</Application>
</Properties>`
}

function corePropertiesXml(context: ReportExportContext): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>${xmlEscape(context.title)}</dc:title>
  <dc:creator>RxnCanvas</dc:creator>
</cp:coreProperties>`
}

function columnName(column: number): string {
  let current = column
  let name = ""
  while (current > 0) {
    const remainder = (current - 1) % 26
    name = String.fromCharCode(65 + remainder) + name
    current = Math.floor((current - 1) / 26)
  }
  return name
}
