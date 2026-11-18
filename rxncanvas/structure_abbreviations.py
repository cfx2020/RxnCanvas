"""Recognize complete terminal groups; the drawing layer decides what to fold."""

from __future__ import annotations

from functools import lru_cache

from .structure_abbreviation_catalog import ABBREVIATIONS


@lru_cache(maxsize=1)
def _catalog():
    from openbabel import openbabel as ob

    reader = ob.OBConversion()
    reader.SetInFormat("smi")
    writer = _canonical_writer()
    catalog = {}
    max_size = 0
    for label, smiles in sorted(ABBREVIATIONS, key=lambda item: (len(item[0]), item[0])):
        template = ob.OBMol()
        if not reader.ReadString(template, smiles):
            raise ValueError(f"Invalid abbreviation template: {label}.")
        catalog.setdefault(writer.WriteString(template).strip(), label)
        max_size = max(max_size, template.NumHvyAtoms())
    return catalog, max_size


def _canonical_writer():
    from openbabel import openbabel as ob

    writer = ob.OBConversion()
    writer.SetOutFormat("can")
    writer.AddOption("n", ob.OBConversion.OUTOPTIONS)
    return writer


def abbreviation_candidates(molecule, reactive_atom_ids: set[int]) -> list[dict]:
    from openbabel import openbabel as ob

    catalog, max_size = _catalog()
    protected = reactive_atom_ids | {atom.GetId() for atom in ob.OBMolAtomIter(molecule) if atom.IsMetal()}
    protected |= {
        neighbor.GetId()
        for atom in ob.OBMolAtomIter(molecule) if atom.GetId() in protected
        for neighbor in ob.OBAtomAtomIter(atom)
    }
    writer = _canonical_writer()
    groups = []
    for bond in ob.OBMolBondIter(molecule):
        if bond.GetBondOrder() != 1 or bond.IsInRing():
            continue
        for root, outside in ((bond.GetBeginAtom(), bond.GetEndAtom()), (bond.GetEndAtom(), bond.GetBeginAtom())):
            if root.GetAtomicNum() == 1 or outside.GetAtomicNum() == 1:
                continue
            members = set()
            pending = [root]
            heavy_count = 0
            while pending:
                atom = pending.pop()
                if atom.GetIdx() in members:
                    continue
                if (
                    atom.GetId() in protected or atom.GetFormalCharge()
                    or atom.GetIsotope() or atom.GetSpinMultiplicity() or atom.IsChiral()
                ):
                    break
                members.add(atom.GetIdx())
                heavy_count += atom.GetAtomicNum() > 1
                if heavy_count > max_size:
                    break
                pending.extend(
                    neighbor for neighbor in ob.OBAtomAtomIter(atom)
                    if neighbor.GetIdx() != outside.GetIdx() and neighbor.GetIdx() not in members
                )
            else:
                if heavy_count < 3:
                    continue
                selection = ob.OBBitVec()
                for index in members:
                    selection.SetBitOn(index)
                fragment = ob.OBMol()
                molecule.CopySubstructure(fragment, selection)
                # CopySubstructure caps cut bonds with H. Restore source H counts
                # before replacing the one external bond with a wildcard.
                for atom in ob.OBMolAtomIter(fragment):
                    atom.SetImplicitHCount(molecule.GetAtomById(atom.GetId()).GetImplicitHCount())
                attachment = fragment.GetAtomById(root.GetId())
                dummy = fragment.NewAtom()
                dummy.SetAtomicNum(0)
                fragment.AddBond(attachment.GetIdx(), dummy.GetIdx(), 1)
                label = catalog.get(writer.WriteString(fragment).strip())
                if label:
                    groups.append({"label": label, "atomMaps": sorted(members)})
    return groups
