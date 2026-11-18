import math
import unittest

from openbabel import openbabel as ob

from rxncanvas.engine_ipc import handle_request
from rxncanvas.structure_perception import perceive_structure


def atom(element, x, y=0, z=0):
    return {"element": element, "x": x, "y": y, "z": z}


def vibration(vectors, frequency=-100):
    return {
        "frequencyCm1": frequency,
        "displacements": [
            {"atomIndex": index, "dx": dx, "dy": dy, "dz": dz}
            for index, (dx, dy, dz) in enumerate(vectors)
        ],
    }


def read_molfile(result):
    conversion = ob.OBConversion()
    conversion.SetInFormat("mol")
    molecule = ob.OBMol()
    if not conversion.ReadString(molecule, result["molfile"]):
        raise AssertionError("Generated Molfile cannot be read")
    return molecule


class StructurePerceptionTests(unittest.TestCase):
    def test_marks_reactive_contacts_and_retains_a_transferring_hydrogen(self):
        atoms = [atom("C", 0), atom("H", 1.3), atom("N", 2.6)]
        for amplitude in (1, -1, 0.01):
            with self.subTest(amplitude=amplitude):
                result = perceive_structure(atoms, 0, 1, vibration([(0, 0, 0), (amplitude, 0, 0), (0, 0, 0)]))
                self.assertEqual(result["reactionBonds"], [
                    {"beginAtomMap": 1, "endAtomMap": 2},
                    {"beginAtomMap": 2, "endAtomMap": 3},
                ])
                molecule = read_molfile(result)
                self.assertEqual(molecule.NumAtoms(), 3)
                self.assertEqual(molecule.GetAtom(2).GetAtomicNum(), 1)
                self.assertEqual(result["charge"], 0)
                self.assertEqual(result["formalCharge"], 0)
        response = handle_request({
            "command": "structure.perceive", "atoms": atoms, "charge": 0, "spinMultiplicity": 1,
            "vibrationMode": vibration([(0, 0, 0), (1, 0, 0), (0, 0, 0)]),
        })
        self.assertTrue(response["ok"])
        self.assertEqual(len(response["data"]["reactionBonds"]), 2)

    def test_does_not_mark_rigid_motion_real_modes_or_incomplete_modes(self):
        atoms = [atom("C", 0), atom("O", 1.2)]
        modes = [
            None,
            vibration([(1, 0, 0), (1, 0, 0)]),
            vibration([(0, -1, 0), (0, 1, 0)]),
            vibration([(1, 0, 0), (-1, 0, 0)], frequency=100),
            vibration([(1, 0, 0)]),
            vibration([(math.nan, 0, 0), (1, 0, 0)]),
        ]
        for mode in modes:
            with self.subTest(mode=mode):
                result = perceive_structure(atoms, 0, 1, mode)
                self.assertEqual(result["reactionBonds"], [])
        distant = perceive_structure([atom("C", 0), atom("Br", 6)], 0, 1, vibration([(0, 0, 0), (1, 0, 0)]))
        self.assertEqual(distant["reactionBonds"], [])

    def test_perceives_multiple_bonds_and_preserves_the_supplied_geometry(self):
        result = perceive_structure([atom("N", 0), atom("N", 1.1)], 0, 1)
        molecule = read_molfile(result)
        self.assertEqual(molecule.GetBond(1, 2).GetBondOrder(), 3)
        self.assertAlmostEqual(molecule.GetAtom(2).GetX(), 1.1)
        self.assertEqual(result["charge"], 0)
        self.assertEqual(result["spinMultiplicity"], 1)

    def test_folds_carbon_hydrogens_without_adding_missing_hydrogens(self):
        result = perceive_structure([
            atom("C", 0), atom("H", 0, 0, 1.09),
            atom("H", 1.02, 0, -0.36), atom("H", -0.51, 0.88, -0.36),
            atom("H", -0.51, -0.88, -0.36),
        ], 0, 1)
        methane = read_molfile(result)
        self.assertEqual(methane.NumAtoms(), 1)
        self.assertEqual(methane.GetFormula(), "CH4")
        nitrogen = read_molfile(perceive_structure([atom("N", 0), atom("N", 1.1)], 0, 1))
        self.assertEqual(nitrogen.GetFormula(), "N2")

    def test_does_not_turn_underbonded_neutral_carbons_into_order_dependent_ions(self):
        atoms = [atom("C", 0), atom("H", 1.09), atom("H", -0.54, 0.94), atom("H", -0.54, -0.94)]
        result = perceive_structure(atoms, 0, 2)
        molecule = read_molfile(result)
        self.assertEqual(sum(a.GetFormalCharge() for a in ob.OBMolAtomIter(molecule)), 0)
        self.assertEqual(molecule.GetFormula(), "CH3")
        self.assertEqual(result["spinMultiplicity"], 2)

    def test_keeps_source_state_when_atomic_charge_assignment_is_unknown(self):
        result = perceive_structure([atom("N", 0), atom("N", 1.1)], 1, 2)
        self.assertEqual(result["charge"], 1)
        self.assertEqual(result["spinMultiplicity"], 2)
        self.assertEqual(result["formalCharge"], 0)
        self.assertTrue(result["warnings"])
        unknown = perceive_structure([atom("N", 0), atom("N", 1.1)], None, None)
        self.assertIsNone(unknown["charge"])
        self.assertIsNone(unknown["spinMultiplicity"])

    def test_command_rejects_invalid_geometry_without_breaking_following_requests(self):
        for atoms in ([], [atom("Xxx", 0)], [atom("C", math.nan)], [atom("C", "0")], [{}], [atom("C", 0)] * 2001):
            with self.subTest(atoms=atoms[:1]):
                result = handle_request({"command": "structure.perceive", "atoms": atoms})
                self.assertFalse(result["ok"])
                self.assertEqual(result["error"]["code"], "invalid_input")
        valid = handle_request({"command": "structure.perceive", "atoms": [atom("He", 0)]})
        self.assertTrue(valid["ok"])
        self.assertIn("molfile", valid["data"])

    def test_rejects_structures_too_large_for_lossless_interchange(self):
        result = handle_request({
            "command": "structure.perceive",
            "atoms": [atom("He", index * 10) for index in range(1000)],
        })
        self.assertFalse(result["ok"])
        self.assertEqual(result["error"]["code"], "invalid_input")
        self.assertIn("999", result["error"]["message"])


if __name__ == "__main__":
    unittest.main()
