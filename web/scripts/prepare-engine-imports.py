"""Build an isolated SciPy import surface for cclib's Gaussian rotation."""

from importlib.util import find_spec
from pathlib import Path
import shutil
import sys


def main() -> None:
    destination = Path(sys.argv[1])
    spec = find_spec("scipy")
    if spec is None or spec.origin is None:
        raise RuntimeError("The locked SciPy dependency is missing.")
    shutil.rmtree(destination, ignore_errors=True)
    scipy = destination / "scipy"
    shutil.copytree(
        Path(spec.origin).parent,
        scipy,
        ignore=shutil.ignore_patterns("__pycache__", "tests"),
    )
    # cclib uses Rotation, never KD trees, triangulation, or rotation splines.
    # Keep SciPy's actual Rotation implementation and its native dependencies.
    (scipy / "spatial" / "__init__.py").write_text(
        "from . import transform\n", encoding="utf-8"
    )
    (scipy / "spatial" / "transform" / "__init__.py").write_text(
        "from ._rotation import Rotation\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
