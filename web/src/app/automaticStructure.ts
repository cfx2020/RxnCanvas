import type { CoordinateAtom, VibrationalMode } from "../domain/sourceParseTypes"
import type { ReactionBond } from "../domain/structurePerception"
import { perceiveBrowserStructure } from "./browserEngine"
import { chemicalMimeTypes, withIndigo } from "./indigoService"
import { selectStructureAbbreviations, type KetMolecule } from "./structureAbbreviations"

type AutomaticStructure = { molfile: string; reactionBonds: ReactionBond[] }

const structureCache = new Map<string, Promise<AutomaticStructure>>()
let pendingPerception: Promise<unknown> = Promise.resolve()

export function automaticStructure(
  atoms: CoordinateAtom[],
  charge: number | null = null,
  spinMultiplicity: number | null = null,
  vibrationMode?: VibrationalMode,
  abbreviateGroups = true,
): Promise<AutomaticStructure> {
  if (!atoms.length) return Promise.resolve({ molfile: "", reactionBonds: [] })
  const input = { atoms, charge, spinMultiplicity, ...(vibrationMode ? { vibrationMode } : {}) }
  const key = JSON.stringify({ ...input, abbreviateGroups })
  const cached = structureCache.get(key)
  if (cached) return cached
  const perception = pendingPerception.then(async () => {
    if (!window.rxncanvasDesktop) return perceiveBrowserStructure(input)
    const response = await window.rxncanvasDesktop.perceiveStructure?.(input)
    if (!response?.ok) throw new Error(response?.error.message ?? "The desktop engine cannot generate structures.")
    return response.data
  })
  pendingPerception = perception.catch(() => undefined)
  const result = perception.then((perceived) => withIndigo(async (service) => {
    if (perceived.warnings.length) console.warn("RxnCanvas automatic structure", {
      charge: perceived.charge,
      spinMultiplicity: perceived.spinMultiplicity,
      formalCharge: perceived.formalCharge,
      warnings: perceived.warnings,
    })
    let layoutInput = perceived.molfile
    if (perceived.abbreviationCandidates.length) {
      const ket = JSON.parse((await service.layout({
        struct: perceived.molfile, output_format: chemicalMimeTypes.ket,
      })).struct) as Record<string, KetMolecule>
      const molecules = Object.values(ket).filter((item) => item.type === "molecule")
      for (const { atomMaps } of perceived.abbreviationCandidates) {
        if (!molecules.some(molecule => atomMaps.every(map => molecule.atoms.some(atom => atom.mapping === map)))) {
          throw new Error("Cannot abbreviate structure: atom mapping was lost during conversion.")
        }
      }
      for (const molecule of molecules) {
        for (const { label, atomMaps } of abbreviateGroups ? selectStructureAbbreviations(molecule, perceived.abbreviationCandidates) : []) {
          const atoms = atomMaps.map(map => molecule.atoms.findIndex(atom => atom.mapping === map))
          molecule.sgroups ??= []
          molecule.sgroups.push({ type: "SUP", atoms, name: label, expanded: false })
        }
      }
      if (!perceived.reactionBonds.length) {
        for (const molecule of molecules) {
          for (const atom of molecule.atoms) delete atom.mapping
        }
      }
      layoutInput = JSON.stringify(ket)
    }
    const laidOut = await service.layout({
      struct: layoutInput,
      output_format: chemicalMimeTypes.mol,
    })
    if (!laidOut.struct.trim()) throw new Error("Indigo returned an empty 2D structure.")
    return { molfile: laidOut.struct, reactionBonds: perceived.reactionBonds }
  })).catch((error: unknown) => {
    structureCache.delete(key)
    throw error
  })
  structureCache.set(key, result)
  if (structureCache.size > 256) structureCache.delete(structureCache.keys().next().value!)
  return result
}
