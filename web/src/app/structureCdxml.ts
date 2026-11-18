import type { ReactionBond } from "../domain/structurePerception"

export async function preserveCdxmlValences(cdxml: string, molfile: string, reactionBonds: ReactionBond[] = []): Promise<string> {
  const { Elements, MolSerializer } = await import("ketcher-core")
  const structure = new MolSerializer().deserialize(molfile)
  const atoms = [...structure.atoms.entries()]
  if (!reactionBonds.length && !atoms.some(([, atom]) => atom.explicitValence >= 0)) return cdxml
  const document = new DOMParser().parseFromString(cdxml, "application/xml")
  const allNodes = [...document.querySelectorAll("fragment > n")]
  const byId = new Map(allNodes.map((node) => [node.getAttribute("id"), node]))
  // Indigo assigns atom IDs before writing superatom wrappers, whose nested
  // fragments change document order but retain those original atom IDs.
  const nodes = allNodes.filter((node) => !["Fragment", "ExternalConnectionPoint"].includes(node.getAttribute("NodeType") ?? ""))
    .sort((a, b) => Number(a.getAttribute("id")) - Number(b.getAttribute("id")))
  const bonds = [...document.querySelectorAll("fragment > b")]
  const indexes = new Map(nodes.map((node, index) => [node.getAttribute("id"), index]))
  const atomIndexes = new Map(atoms.map(([id], index) => [id, index]))
  const atomIndex = (nodeId: string | null, bondId: string | null): number | undefined => {
    const visited = new Set<string | null>()
    while (!indexes.has(nodeId)) {
      if (visited.has(nodeId)) return undefined
      visited.add(nodeId)
      const node = byId.get(nodeId)
      if (node?.getAttribute("NodeType") !== "Fragment") return undefined
      const fragment = [...node.children].find((child) => child.tagName === "fragment")
      if (!fragment) return undefined
      const connections = [...fragment.children].filter((child) => child.getAttribute("NodeType") === "ExternalConnectionPoint")
      const order = node.getAttribute("BondOrdering")?.trim().split(/\s+/) ?? []
      const connectionId = connections.length === 1
        ? connections[0].getAttribute("id")
        : fragment.getAttribute("ConnectionOrder")?.trim().split(/\s+/)[order.indexOf(bondId ?? "")]
      if (!connectionId) return undefined
      const bridge = bonds.find((bond) => bond.parentElement === fragment
        && [bond.getAttribute("B"), bond.getAttribute("E")].includes(connectionId))
      if (!bridge) return undefined
      nodeId = bridge.getAttribute(bridge.getAttribute("B") === connectionId ? "E" : "B")
      bondId = bridge.getAttribute("id")
    }
    return indexes.get(nodeId)
  }
  const pair = (a: number | undefined, b: number | undefined) => {
    if (a === undefined || b === undefined) throw new Error("Cannot preserve CDXML valences: invalid atom mapping.")
    return a < b ? `${a}:${b}` : `${b}:${a}`
  }
  const sourceBonds = [...structure.bonds.values()].map((bond) => pair(atomIndexes.get(bond.begin), atomIndexes.get(bond.end))).sort()
  const chemicalBonds = bonds.filter((bond) => ![bond.getAttribute("B"), bond.getAttribute("E")]
    .some((id) => byId.get(id)?.getAttribute("NodeType") === "ExternalConnectionPoint"))
  const exportedBonds = chemicalBonds
    .map((bond) => pair(atomIndex(bond.getAttribute("B"), bond.getAttribute("id")), atomIndex(bond.getAttribute("E"), bond.getAttribute("id")))).sort()
  if (document.querySelector("parsererror") || nodes.length !== atoms.length || byId.size !== allNodes.length
    || nodes.some((node) => !Number.isSafeInteger(Number(node.getAttribute("id"))) || Number(node.getAttribute("id")) <= 0)
    || atoms.some(([, atom], index) => {
      const element = Elements.get(atom.label)
      return element
        ? Number(nodes[index].getAttribute("Element") ?? 6) !== element.number
        : nodes[index].getAttribute("NodeType") !== "GenericNickname"
    })
    || JSON.stringify(sourceBonds) !== JSON.stringify(exportedBonds)) {
    throw new Error("Cannot preserve CDXML valences: atom mapping changed during conversion.")
  }
  structure.initHalfBonds()
  structure.initNeighbors()
  // Indigo's CDXML writer omits hydrogen counts on unlabeled carbons,
  // even when a nondefault Molfile valence explicitly forbids an extra H.
  for (const [index, [id, atom]] of atoms.entries()) {
    if (atom.explicitValence < 0 || !Elements.get(atom.label)) continue
    structure.calcImplicitHydrogen(id, true)
    nodes[index].setAttribute("NumHydrogens", String(atom.implicitH))
  }
  if (reactionBonds.length) {
    const mappedIndexes = new Map(atoms.map(([, atom], index) => [Number(atom.aam), index]))
    if (mappedIndexes.size !== atoms.length || [...mappedIndexes.keys()].some((value) => !Number.isSafeInteger(value) || value <= 0)) {
      throw new Error("Cannot draw reaction contacts: atom mapping was lost during layout.")
    }
    let nextId = Math.max(0, ...[...document.querySelectorAll("[id]")].map((element) => Number(element.getAttribute("id")))) + 1
    for (const { beginAtomMap, endAtomMap } of reactionBonds) {
      const begin = mappedIndexes.get(beginAtomMap)
      const end = mappedIndexes.get(endAtomMap)
      if (begin === undefined || end === undefined || begin === end) {
        throw new Error("Cannot draw reaction contacts: invalid atom mapping.")
      }
      const bond = chemicalBonds.find((bond) => pair(
        atomIndex(bond.getAttribute("B"), bond.getAttribute("id")),
        atomIndex(bond.getAttribute("E"), bond.getAttribute("id")),
      ) === pair(begin, end))
      if (bond) {
        bond.setAttribute("Display", "Dash")
        if (Number(bond.getAttribute("Order") ?? 1) > 1) bond.setAttribute("Display2", "Dash")
        continue
      }
      const start = nodes[begin].getAttribute("p")?.trim().split(/\s+/).map(Number)
      const finish = nodes[end].getAttribute("p")?.trim().split(/\s+/).map(Number)
      const page = document.querySelector("page")
      if (!page || start?.length !== 2 || finish?.length !== 2 || ![...start, ...finish].every(Number.isFinite)) {
        throw new Error("Cannot draw reaction contacts: missing 2D atom coordinates.")
      }
      const length = Math.hypot(finish[0] - start[0], finish[1] - start[1])
      if (length <= 1e-6) continue
      // A graphic does not add chemical connectivity or change inferred H counts.
      // Leave room around heteroatom labels just as a chemical bond would.
      const trim = (index: number) => Number(nodes[index].getAttribute("Element") ?? 6) === 6 ? 0 : Math.min(7, length / 3)
      const from = trim(begin) / length
      const to = 1 - trim(end) / length
      const point = (fraction: number) => start.map((value, axis) => value + (finish[axis] - value) * fraction)
      const graphic = document.createElement("graphic")
      graphic.setAttribute("id", String(nextId++))
      graphic.setAttribute("GraphicType", "Line")
      graphic.setAttribute("LineType", "Dashed")
      graphic.setAttribute("BoundingBox", [...point(from), ...point(to)].join(" "))
      page.append(graphic)
    }
    for (const node of nodes) {
      node.removeAttribute("AtomNumber")
      node.removeAttribute("ShowAtomNumber")
    }
  }
  return new XMLSerializer().serializeToString(document)
}
