import type { StructureAbbreviation } from "../domain/structurePerception"

export type KetMolecule = {
  type: "molecule"
  atoms: { label: string; mapping?: number; location: number[] }[]
  bonds: { type: number; atoms: number[] }[]
  sgroups?: { type: string; atoms: number[]; name: string; expanded: boolean }[]
}

export function selectStructureAbbreviations(
  molecule: KetMolecule,
  candidates: StructureAbbreviation[],
): StructureAbbreviation[] {
  const heavyCount = molecule.atoms.filter(atom => atom.label !== "H").length
  const byMap = new Map(molecule.atoms.map((atom, index) => [atom.mapping, index]))
  const groups = candidates.flatMap(group => {
    const indices = group.atomMaps.map(map => byMap.get(map))
    if (indices.some(index => index === undefined)) return []
    const atoms = indices as number[]
    const size = atoms.filter(index => molecule.atoms[index].label !== "H").length
    if (size < 3 || size > heavyCount * 0.7) return []
    return [{ group, atoms, size }]
  }).sort((a, b) => b.size - a.size || a.group.label.localeCompare(b.group.label))
  if (!groups.length) return []

  const crowded = heavyCount < 24 ? crowdedAtoms(molecule) : null
  const selected: StructureAbbreviation[] = []
  const hidden = new Set<number>()
  let hiddenHeavyCount = 0
  for (const { group, atoms, size } of groups) {
    if (atoms.some(index => hidden.has(index))) continue
    if (hiddenHeavyCount + size > heavyCount - Math.max(6, Math.ceil(heavyCount * 0.3))) continue
    if (crowded && !atoms.some(index => crowded.has(index))) continue
    selected.push(group)
    atoms.forEach(index => hidden.add(index))
    hiddenHeavyCount += size
  }
  return selected
}

function crowdedAtoms({ atoms, bonds }: KetMolecule): Set<number> {
  const distance = (a: number, b: number) => Math.hypot(
    atoms[a].location[0] - atoms[b].location[0],
    atoms[a].location[1] - atoms[b].location[1],
  )
  const lengths = bonds.map(bond => distance(bond.atoms[0], bond.atoms[1])).filter(length => length > 0).sort((a, b) => a - b)
  const bondLength = lengths[Math.floor(lengths.length / 2)]
  const crowded = new Set<number>()
  if (!bondLength) return crowded
  const bonded = new Set(bonds.map(({ atoms: [a, b] }) => `${Math.min(a, b)}:${Math.max(a, b)}`))
  for (let a = 0; a < atoms.length; a++) {
    for (let b = a + 1; b < atoms.length; b++) {
      if (!bonded.has(`${a}:${b}`) && distance(a, b) < bondLength * 0.65) {
        crowded.add(a)
        crowded.add(b)
      }
    }
  }
  const side = (a: number, b: number, c: number) =>
    (atoms[b].location[0] - atoms[a].location[0]) * (atoms[c].location[1] - atoms[a].location[1])
    - (atoms[b].location[1] - atoms[a].location[1]) * (atoms[c].location[0] - atoms[a].location[0])
  for (let i = 0; i < bonds.length; i++) {
    const [a, b] = bonds[i].atoms
    for (let j = i + 1; j < bonds.length; j++) {
      const [c, d] = bonds[j].atoms
      if (new Set([a, b, c, d]).size < 4) continue
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) {
        for (const index of [a, b, c, d]) crowded.add(index)
      }
    }
  }
  return crowded
}
