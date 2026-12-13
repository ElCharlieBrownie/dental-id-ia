"""Centralized FDI anatomical catalog (backend source of truth).

Reference system: FDI World Dental Federation two-digit notation
(ISO 3950) — first digit = quadrant, second = position from the midline.
Quadrants: 1 upper right, 2 upper left, 3 lower left, 4 lower right
(permanent); 5-8 repeat the same distribution for primary dentition.
Positions permanent: 1 central incisor, 2 lateral incisor, 3 canine,
4 first premolar, 5 second premolar, 6 first molar, 7 second molar,
8 third molar. Primary: 1-3 same, 4 first molar, 5 second molar.

The FDI code is the immutable official identifier; the anatomical name
is presentation only and is never inferred for unknown codes. Note the
comparison engine and Finding schema remain permanent-only per the
approved specification (T-07); temporal codes resolve here for catalog
completeness and future use, without widening engine scope.
"""

from dataclasses import dataclass

_QUADRANT_META = {
    1: ("upper", "right", "superior derecho"),
    2: ("upper", "left", "superior izquierdo"),
    3: ("lower", "left", "inferior izquierdo"),
    4: ("lower", "right", "inferior derecho"),
    5: ("upper", "right", "superior derecho"),
    6: ("upper", "left", "superior izquierdo"),
    7: ("lower", "left", "inferior izquierdo"),
    8: ("lower", "right", "inferior derecho"),
}

_PERMANENT_POSITIONS = {
    1: "Incisivo central",
    2: "Incisivo lateral",
    3: "Canino",
    4: "Primer premolar",
    5: "Segundo premolar",
    6: "Primer molar",
    7: "Segundo molar",
    8: "Tercer molar",
}

_PRIMARY_POSITIONS = {
    1: "Incisivo central",
    2: "Incisivo lateral",
    3: "Canino",
    4: "Primer molar",
    5: "Segundo molar",
}


@dataclass(frozen=True)
class FdiTooth:
    fdi_code: str
    quadrant: int
    position: int
    dentition: str  # "permanent" | "primary"
    arch: str  # "upper" | "lower"
    side: str  # "right" | "left"
    tooth_name: str  # anatomical base name, e.g. "Primer molar"
    display_name: str  # e.g. "Primer molar superior derecho"


def _build_catalog() -> dict[str, FdiTooth]:
    catalog: dict[str, FdiTooth] = {}
    for quadrant in range(1, 9):
        arch, side, quadrant_label = _QUADRANT_META[quadrant]
        dentition = "permanent" if quadrant <= 4 else "primary"
        positions = _PERMANENT_POSITIONS if dentition == "permanent" else _PRIMARY_POSITIONS
        for position, base_name in positions.items():
            code = f"{quadrant}{position}"
            display = f"{base_name} {quadrant_label}"
            if dentition == "primary":
                display += " (temporal)"
            if position == 8:  # third molar: standard synonym, still unique per quadrant
                display += " (muela del juicio)"
            catalog[code] = FdiTooth(
                fdi_code=code,
                quadrant=quadrant,
                position=position,
                dentition=dentition,
                arch=arch,
                side=side,
                tooth_name=base_name,
                display_name=display,
            )
    return catalog


FDI_CATALOG: dict[str, FdiTooth] = _build_catalog()


def get_tooth(fdi_code: str) -> FdiTooth | None:
    return FDI_CATALOG.get(fdi_code)


def anatomical_name(fdi_code: str) -> str | None:
    tooth = FDI_CATALOG.get(fdi_code)
    return tooth.display_name if tooth else None


def format_fdi_label(fdi_code: str) -> str:
    """`16 — Primer molar superior derecho`; unknown codes pass through."""
    name = anatomical_name(fdi_code)
    return f"{fdi_code} — {name}" if name else fdi_code


def list_by_dentition(dentition: str) -> list[FdiTooth]:
    return [t for t in FDI_CATALOG.values() if t.dentition == dentition]
