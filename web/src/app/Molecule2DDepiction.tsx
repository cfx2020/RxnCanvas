import { useEffect, useMemo, useState } from "react"
import type { CoordinateAtom } from "../domain/sourceParseTypes"
import { StructureUnavailableIcon } from "./StructureUnavailableIcon"
import { renderManualStructureSvg } from "./manualStructureDepiction"
import { automaticStructure } from "./automaticStructure"

type Molecule2DDepictionProps = {
  atoms: CoordinateAtom[]
  formula: string
  manualMolfile?: string
  charge?: number | null
  spinMultiplicity?: number | null
  abbreviateGroups?: boolean
  label: string
  width: number
  height: number
  className?: string
  emptyText?: string
}

export function Molecule2DDepiction({
  atoms,
  formula,
  manualMolfile,
  charge = null,
  spinMultiplicity = null,
  abbreviateGroups = true,
  label,
  width,
  height,
  className = "",
  emptyText = "2D depiction unavailable",
}: Molecule2DDepictionProps) {
  const depictionKey = useMemo(
    () => JSON.stringify([manualMolfile || atoms, charge, spinMultiplicity, abbreviateGroups, width, height]),
    [abbreviateGroups, atoms, charge, height, manualMolfile, spinMultiplicity, width],
  )
  const [depiction, setDepiction] = useState<{ key: string; src: string | null } | null>(null)
  const src = depiction?.key === depictionKey ? depiction.src : null

  useEffect(() => {
    if (!manualMolfile && !atoms.length) return
    let active = true
    const molfile = manualMolfile
      ? Promise.resolve(manualMolfile)
      : automaticStructure(atoms, charge, spinMultiplicity, undefined, abbreviateGroups).then((structure) => structure.molfile)
    void molfile.then((structure) => renderManualStructureSvg(structure, width, height))
      .then((rendered) => {
        if (active) {
          setDepiction({
            key: depictionKey,
            src: rendered ? `data:image/svg+xml,${encodeURIComponent(rendered)}` : null,
          })
        }
      })
      .catch((error: unknown) => {
        console.warn("RxnCanvas 2D generation failed", error)
        if (active) setDepiction({ key: depictionKey, src: null })
      })
    return () => {
      active = false
    }
  }, [abbreviateGroups, atoms, charge, depictionKey, height, manualMolfile, spinMultiplicity, width])

  if (src) {
    return (
      <div
        className={`molecule-2d-depiction ${className}`.trim()}
        role="img"
        aria-label={`${label} 2D structure depiction`}
        title={formula}
        data-testid="molecule-2d-depiction"
      >
        <img src={src} width={width} height={height} alt="" draggable={false} />
      </div>
    )
  }

  return (
    <div
      className={`molecule-2d-depiction molecule-2d-depiction-placeholder ${className}`.trim()}
      role="img"
      aria-label={`${label} ${emptyText}`}
      title={formula}
      data-testid="molecule-2d-depiction-placeholder"
      data-depiction-pending={(manualMolfile || atoms.length) && depiction?.key !== depictionKey ? true : undefined}
    >
      <StructureUnavailableIcon className="structure-unavailable-icon" />
    </div>
  )
}
