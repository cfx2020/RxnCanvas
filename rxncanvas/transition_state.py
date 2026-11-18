"""Heuristic drawing annotations from bond stretching in one imaginary mode."""

import math


def reaction_contacts(coordinates, mode):
    from openbabel import openbabel as ob

    if not isinstance(mode, dict):
        return []
    frequency = mode.get("frequencyCm1")
    if type(frequency) not in (int, float) or not math.isfinite(frequency) or frequency >= 0:
        return []
    displacements = mode.get("displacements")
    if not isinstance(displacements, list) or len(displacements) != len(coordinates):
        return []
    vectors = {}
    for displacement in displacements:
        if not isinstance(displacement, dict):
            return []
        index = displacement.get("atomIndex")
        vector = tuple(displacement.get(axis) for axis in ("dx", "dy", "dz"))
        if (type(index) is not int or not 0 <= index < len(coordinates) or index in vectors
                or any(type(value) not in (int, float) or not math.isfinite(value) for value in vector)):
            return []
        vectors[index] = vector
    amplitude = max(math.hypot(*vector) for vector in vectors.values())
    if amplitude <= 1e-12:
        return []
    candidates = []
    for begin, (number, xyz) in enumerate(coordinates):
        for end in range(begin + 1, len(coordinates)):
            other_number, other_xyz = coordinates[end]
            delta = tuple(b - a for a, b in zip(xyz, other_xyz))
            distance = math.hypot(*delta)
            radius_sum = ob.GetCovalentRad(number) + ob.GetCovalentRad(other_number)
            # Local contacts only: distant atoms moving with a ligand are not
            # reaction bonds. These are drawing thresholds, not a TS classifier.
            if not 0.6 * radius_sum <= distance <= 1.5 * radius_sum:
                continue
            stretch = abs(sum(
                delta[axis] / distance * (vectors[end][axis] - vectors[begin][axis]) / amplitude
                for axis in range(3)
            ))
            candidates.append((begin, end, stretch))
    strongest = max((stretch for _, _, stretch in candidates), default=0)
    threshold = max(0.25, strongest * 0.4)
    return [(begin, end) for begin, end, stretch in candidates if stretch >= threshold]
