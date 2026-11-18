import unittest

from openbabel import openbabel as ob

from rxncanvas.structure_abbreviations import abbreviation_candidates


def molecule(smiles):
    conversion = ob.OBConversion()
    conversion.SetInFormat("smi")
    result = ob.OBMol()
    if not conversion.ReadString(result, smiles):
        raise AssertionError("Invalid fixture")
    return result


class StructureAbbreviationTests(unittest.TestCase):
    def test_recognizes_different_standard_groups_without_changing_the_graph(self):
        structure = molecule("CCCCN(C(=O)OC(C)(C)C)Cc1ccccc1")
        before = structure.GetFormula(), structure.NumAtoms(), structure.NumBonds()
        groups = abbreviation_candidates(structure, set())
        self.assertTrue({"Boc", "Bn", "Ph", "tBu", "Bu"} <= {group["label"] for group in groups})
        self.assertEqual((structure.GetFormula(), structure.NumAtoms(), structure.NumBonds()), before)

    def test_checks_attachment_position_hydrogens_and_the_complete_fragment(self):
        for smiles, label in (
            ("CC(C)NCC", "iPr"),
            ("C[Si](C)(C)OCCC", "TMS"),
            ("CC(C)(C)[Si](C)(C)OCCC", "TBDMS"),
            ("CC(C)(C)[Si](c1ccccc1)(c1ccccc1)OCCC", "TBDPS"),
            ("CC(C)(C)OC(=O)NCCC", "Boc"),
            ("c1ccccc1COC(=O)NCCC", "Cbz"),
            ("CCCCOC(c1ccccc1)(c1ccccc1)c1ccccc1", "CPh3"),
        ):
            with self.subTest(label=label):
                groups = abbreviation_candidates(molecule(smiles), set())
                self.assertIn(label, {group["label"] for group in groups})
        for smiles in ("Fc1ccccc1CCCC", "c1ccc2ccccc2c1CCCC", "[c]1ccccc1CCCC"):
            self.assertNotIn("Ph", {group["label"] for group in abbreviation_candidates(molecule(smiles), set())})

    def test_protects_reaction_atoms_neighbors_and_metal_coordination(self):
        structure = molecule("c1ccccc1C(c2ccccc2)C(c3ccccc3)CCCCCCCCCCCC")
        groups = [group for group in abbreviation_candidates(structure, set()) if group["label"] == "Ph"]
        self.assertEqual(len(groups), 3)
        protected_ring = set(groups[0]["atomMaps"])
        ring_atom = structure.GetAtom(groups[0]["atomMaps"][0])
        protected = abbreviation_candidates(structure, {ring_atom.GetId()})
        self.assertTrue(all(not protected_ring.intersection(group["atomMaps"]) for group in protected))
        attachment = next(
            neighbor for index in protected_ring
            for neighbor in ob.OBAtomAtomIter(structure.GetAtom(index))
            if neighbor.GetIdx() not in protected_ring
        )
        protected = abbreviation_candidates(structure, {attachment.GetId()})
        self.assertTrue(all(not protected_ring.intersection(group["atomMaps"]) for group in protected))
        coordinated = molecule("c1ccccc1[Ni](c2ccccc2)(c3ccccc3)CCCCCCCCCCCC")
        self.assertNotIn("Ph", {group["label"] for group in abbreviation_candidates(coordinated, set())})

    def test_preserves_substituted_fused_isotopic_and_charged_aromatic_groups(self):
        for decoration in ("Fc1ccccc1", "[13cH]1ccccc1", "c1ccc2ccccc2c1", "[c-]1ccccc1"):
            structure = molecule(f"{decoration}C(c1ccccc1)(c1ccccc1)CCCCCCCCCCCC")
            groups = [group for group in abbreviation_candidates(structure, set()) if group["label"] == "Ph"]
            self.assertEqual(len(groups), 2, decoration)
            for group in groups:
                self.assertTrue(all(
                    not structure.GetAtom(index).GetIsotope()
                    and not structure.GetAtom(index).GetFormalCharge()
                    for index in group["atomMaps"]
                ))

    def test_recognition_is_independent_of_size_and_keeps_explicit_polar_hydrogens(self):
        structure = molecule("CC(=O)OCCC")
        implicit = abbreviation_candidates(structure, set())
        structure.AddHydrogens()
        explicit = abbreviation_candidates(structure, set())
        self.assertIn("OAc", {group["label"] for group in implicit})
        self.assertEqual({group["label"] for group in implicit}, {group["label"] for group in explicit})


if __name__ == "__main__":
    unittest.main()
