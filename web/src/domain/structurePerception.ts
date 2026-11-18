import type { CoordinateAtom, VibrationalMode } from "./sourceParseTypes"

export type ReactionBond = {
  beginAtomMap: number
  endAtomMap: number
}

export type StructureAbbreviation = {
  label: string
  atomMaps: number[]
}

export type StructurePerceptionInput = {
  atoms: CoordinateAtom[]
  charge: number | null
  spinMultiplicity: number | null
  vibrationMode?: VibrationalMode
}

export type StructurePerceptionResult = {
  molfile: string
  charge: number | null
  spinMultiplicity: number | null
  formalCharge: number
  warnings: string[]
  abbreviationCandidates: StructureAbbreviation[]
  reactionBonds: ReactionBond[]
}

export type StructurePerceptionResponse =
  | { ok: true; data: StructurePerceptionResult }
  | { ok: false; error: { code: string; message: string } }
