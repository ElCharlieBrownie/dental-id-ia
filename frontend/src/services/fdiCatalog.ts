// FDI anatomical catalog — frontend mirror of
// backend/src/domain/fdi_catalog.py (same generation rules, same strings).
// Reference: FDI World Dental Federation two-digit notation (ISO 3950):
// quadrant digit + position from the midline. The FDI code is the
// immutable official identifier; names are presentation only and are
// never inferred for unknown codes.

export interface FdiTooth {
  fdiCode: string;
  quadrant: number;
  position: number;
  dentition: "permanent" | "primary";
  arch: "upper" | "lower";
  side: "right" | "left";
  /** Anatomical base name, e.g. "Primer molar". */
  toothName: string;
  /** Full display name, e.g. "Primer molar superior derecho". */
  displayName: string;
}

const QUADRANT_META: Record<number, { arch: FdiTooth["arch"]; side: FdiTooth["side"]; label: string }> = {
  1: { arch: "upper", side: "right", label: "superior derecho" },
  2: { arch: "upper", side: "left", label: "superior izquierdo" },
  3: { arch: "lower", side: "left", label: "inferior izquierdo" },
  4: { arch: "lower", side: "right", label: "inferior derecho" },
  5: { arch: "upper", side: "right", label: "superior derecho" },
  6: { arch: "upper", side: "left", label: "superior izquierdo" },
  7: { arch: "lower", side: "left", label: "inferior izquierdo" },
  8: { arch: "lower", side: "right", label: "inferior derecho" },
};

const PERMANENT_POSITIONS: Record<number, string> = {
  1: "Incisivo central",
  2: "Incisivo lateral",
  3: "Canino",
  4: "Primer premolar",
  5: "Segundo premolar",
  6: "Primer molar",
  7: "Segundo molar",
  8: "Tercer molar",
};

const PRIMARY_POSITIONS: Record<number, string> = {
  1: "Incisivo central",
  2: "Incisivo lateral",
  3: "Canino",
  4: "Primer molar",
  5: "Segundo molar",
};

function buildCatalog(): Record<string, FdiTooth> {
  const catalog: Record<string, FdiTooth> = {};
  for (let quadrant = 1; quadrant <= 8; quadrant += 1) {
    const meta = QUADRANT_META[quadrant];
    const dentition: FdiTooth["dentition"] = quadrant <= 4 ? "permanent" : "primary";
    const positions = dentition === "permanent" ? PERMANENT_POSITIONS : PRIMARY_POSITIONS;
    for (const [positionText, toothName] of Object.entries(positions)) {
      const position = Number(positionText);
      const fdiCode = `${quadrant}${position}`;
      let displayName = `${toothName} ${meta.label}`;
      if (dentition === "primary") displayName += " (temporal)";
      if (position === 8) displayName += " (muela del juicio)";
      catalog[fdiCode] = {
        fdiCode,
        quadrant,
        position,
        dentition,
        arch: meta.arch,
        side: meta.side,
        toothName,
        displayName,
      };
    }
  }
  return catalog;
}

export const FDI_CATALOG: Record<string, FdiTooth> = buildCatalog();

export function getFdiTooth(fdiCode: string): FdiTooth | undefined {
  return FDI_CATALOG[fdiCode];
}

export function anatomicalName(fdiCode: string): string | undefined {
  return FDI_CATALOG[fdiCode]?.displayName;
}

/** `16 — Primer molar superior derecho`; unknown codes pass through. */
export function formatFdiLabel(fdiCode: string): string {
  const name = anatomicalName(fdiCode);
  return name ? `${fdiCode} — ${name}` : fdiCode;
}

export function fdiTeethByDentition(dentition: FdiTooth["dentition"]): FdiTooth[] {
  return Object.values(FDI_CATALOG).filter((t) => t.dentition === dentition);
}
