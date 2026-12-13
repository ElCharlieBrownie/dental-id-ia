import { describe, expect, it } from "vitest";
import {
  FDI_CATALOG,
  anatomicalName,
  fdiTeethByDentition,
  formatFdiLabel,
  getFdiTooth,
} from "./fdiCatalog";

describe("FDI catalog (frontend mirror)", () => {
  it("contains 32 permanent and 20 primary teeth", () => {
    expect(fdiTeethByDentition("permanent")).toHaveLength(32);
    expect(fdiTeethByDentition("primary")).toHaveLength(20);
    expect(Object.keys(FDI_CATALOG)).toHaveLength(52);
  });

  it("covers the four quadrants in each dentition without duplicate names", () => {
    expect(new Set(fdiTeethByDentition("permanent").map((t) => t.quadrant))).toEqual(
      new Set([1, 2, 3, 4]),
    );
    expect(new Set(fdiTeethByDentition("primary").map((t) => t.quadrant))).toEqual(
      new Set([5, 6, 7, 8]),
    );
    const names = Object.values(FDI_CATALOG).map((t) => t.displayName);
    expect(new Set(names).size).toBe(names.length);
  });

  it("matches the backend contract on spot checks", () => {
    const expected: Record<string, string> = {
      "11": "Incisivo central superior derecho",
      "16": "Primer molar superior derecho",
      "18": "Tercer molar superior derecho (muela del juicio)",
      "21": "Incisivo central superior izquierdo",
      "38": "Tercer molar inferior izquierdo (muela del juicio)",
      "44": "Primer premolar inferior derecho",
      "51": "Incisivo central superior derecho (temporal)",
      "55": "Segundo molar superior derecho (temporal)",
      "65": "Segundo molar superior izquierdo (temporal)",
      "85": "Segundo molar inferior derecho (temporal)",
    };
    for (const [code, display] of Object.entries(expected)) {
      expect(anatomicalName(code)).toBe(display);
      expect(getFdiTooth(code)?.fdiCode).toBe(code);
    }
  });

  it("always shows FDI next to the anatomical name and never infers names", () => {
    expect(formatFdiLabel("16")).toBe("16 — Primer molar superior derecho");
    expect(formatFdiLabel("99")).toBe("99");
    expect(getFdiTooth("54")?.dentition).toBe("primary");
  });
});
