"""Infer an editable bond graph from source coordinates, before 2D layout."""

from __future__ import annotations

import math
from typing import Any

from .structure_abbreviations import abbreviation_candidates
from .transition_state import reaction_contacts


def perceive_structure(atoms: Any, charge: Any = None, spin_multiplicity: Any = None, vibration_mode: Any = None) -> dict[str, Any]:
    if not isinstance(atoms, list) or not 1 <= len(atoms) <= 2000:
        raise ValueError("Structure generation requires 1 to 2000 coordinate atoms.")
    if charge is not None and (type(charge) is not int or abs(charge) > 1000):
        raise ValueError("Charge must be an integer or null.")
    if spin_multiplicity is not None and (type(spin_multiplicity) is not int or not 1 <= spin_multiplicity <= 2000):
        raise ValueError("Spin multiplicity must be a positive integer or null.")

    from openbabel import openbabel as ob

    coordinates = []
    for atom in atoms:
        if not isinstance(atom, dict) or not isinstance(atom.get("element"), str):
            raise ValueError("Each atom needs an element and finite x, y, z coordinates in angstroms.")
        atomic_number = ob.GetAtomicNum(atom["element"])
        if not atomic_number or ob.GetSymbol(atomic_number) != atom["element"]:
            raise ValueError(f"Unknown element: {atom['element']!r}.")
        xyz = tuple(atom.get(axis) for axis in ("x", "y", "z"))
        if any(type(value) not in (int, float) or not math.isfinite(value) or abs(value) > 1e6 for value in xyz):
            raise ValueError("Atom coordinates must be finite numbers in angstroms.")
        coordinates.append((atomic_number, xyz))

    molecule = ob.OBMol()
    molecule.BeginModify()
    for atomic_number, xyz in coordinates:
        atom = molecule.NewAtom()
        atom.SetAtomicNum(atomic_number)
        atom.SetVector(*xyz)
    molecule.EndModify()
    molecule.SetDimension(3)
    molecule.ConnectTheDots()
    molecule.PerceiveBondOrders()
    # The Gaussian reader's greedy AssignTotalChargeToAtoms can invent C-/C+
    # pairs and leave a nonzero sum for a neutral complex. Keep source state
    # separate; a net charge determines an atomic charge only for a single atom.
    if charge is not None:
        molecule.SetTotalCharge(charge)
        if molecule.NumAtoms() == 1:
            molecule.GetAtom(1).SetFormalCharge(charge)
    if spin_multiplicity is not None:
        molecule.SetTotalSpinMultiplicity(spin_multiplicity)
    formal_charge = sum(atom.GetFormalCharge() for atom in ob.OBMolAtomIter(molecule))
    warnings = []
    if charge is not None and formal_charge != charge:
        warnings.append(
            f"Source charge {charge:+d} is retained as molecular metadata; "
            f"inferred atomic formal charges sum to {formal_charge:+d}."
        )
    contacts = reaction_contacts(coordinates, vibration_mode)
    reactive_atoms = {index for contact in contacts for index in contact}
    # Keep transferring hydrogens explicit; fold spectator C-H bonds while
    # retaining their H count. OB atom IDs survive deletion and renumbering.
    for atom in list(ob.OBMolAtomIter(molecule)):
        if atom.IsNonPolarHydrogen() and atom.GetHvyDegree() == 1 and atom.GetId() not in reactive_atoms:
            neighbor = next(ob.OBAtomAtomIter(atom))
            neighbor.SetImplicitHCount(neighbor.GetImplicitHCount() + 1)
            molecule.DeleteAtom(atom)
    abbreviations = abbreviation_candidates(molecule, reactive_atoms)
    atom_maps = {}
    if contacts or abbreviations:
        for atom in ob.OBMolAtomIter(molecule):
            atom_maps[atom.GetId()] = atom.GetIdx()
            atom_class = ob.OBPairInteger()
            atom_class.SetAttribute("Atom Class")
            atom_class.SetValue(atom.GetIdx())
            atom.CloneData(atom_class)
    # Open Babel's V3000 writer omits nondefault valences, which can add
    # hydrogens on reimport. V2000 preserves them for Indigo's layout input.
    if molecule.NumAtoms() > 999 or molecule.NumBonds() > 999:
        raise ValueError("Automatic 2D generation supports up to 999 displayed atoms and bonds.")
    conversion = ob.OBConversion()
    conversion.SetOutFormat("mol")
    if contacts or abbreviations:
        conversion.AddOption("a", ob.OBConversion.OUTOPTIONS)
    molfile = conversion.WriteString(molecule)
    if not molfile.strip():
        raise RuntimeError("Open Babel could not generate a Molfile.")
    return {
        "molfile": molfile,
        "charge": charge,
        "spinMultiplicity": spin_multiplicity,
        "formalCharge": formal_charge,
        "warnings": warnings,
        "abbreviationCandidates": abbreviations,
        "reactionBonds": [
            {"beginAtomMap": atom_maps[begin], "endAtomMap": atom_maps[end]}
            for begin, end in contacts
        ],
    }
