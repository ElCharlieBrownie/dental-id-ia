import { describe, expect, it } from "vitest";
import { compareDemoFindings } from "./comparisonEngine";
import { seedDemoState } from "./demoRepository";
import type { DentalFinding } from "../types";

function finding(
  fdiCode: string,
  overrides: Partial<DentalFinding> = {},
): DentalFinding {
  return {
    fdiCode,
    presence: "PRESENT",
    restorationVisible: false,
    crownVisible: false,
    endodonticTreatmentVisible: false,
    confidence: "HIGH",
    note: "fixture",
    ...overrides,
  };
}

function compare(am: DentalFinding[], pm: DentalFinding[]) {
  return compareDemoFindings({
    caseId: "demo-case-001",
    anteMortemRecordId: "am-1",
    postMortemRecordId: "pm-1",
    amAnalysisId: "ana-am",
    pmAnalysisId: "ana-pm",
    amFindings: am,
    pmFindings: pm,
  });
}

describe("compareDemoFindings (T-07 mirror engine)", () => {
  it("exact matches are concordant", () => {
    const result = compare([finding("11")], [finding("11")]);
    expect(result.counts.concordant).toBe(1);
    expect(result.characteristicCounts?.concordant).toBe(4);
  });

  it("discordant crown is DISCREPANT with justification", () => {
    const result = compare([finding("16", { crownVisible: true })], [finding("16")]);
    const tooth = result.toothResults[0];
    expect(tooth.status).toBe("DISCREPANT");
    expect(tooth.discrepantCharacteristics).toContain("crownVisible");
    const crown = tooth.characteristics.find((c) => c.characteristic === "crownVisible");
    expect(crown?.status).toBe("DISCORDANT");
    expect(crown?.justification).toMatch(/especialista/);
  });

  it("omitted tooth is INDETERMINATE, never dental absence", () => {
    const result = compare([finding("46")], []);
    expect(result.toothResults[0].status).toBe("INDETERMINATE");
    expect(result.toothResults[0].characteristics[0].justification).toMatch(/omitida/);
    expect(result.counts.discrepant).toBe(0);
  });

  it("explicit UNKNOWN is NOT_COMPARABLE and tooth NOT_ASSESSABLE", () => {
    const result = compare(
      [
        finding("36", {
          presence: "UNKNOWN",
          restorationVisible: null,
          crownVisible: null,
          endodonticTreatmentVisible: null,
        }),
      ],
      [finding("36")],
    );
    expect(result.toothResults[0].status).toBe("NOT_ASSESSABLE");
    expect(result.toothResults[0].characteristics[0].status).toBe("NOT_COMPARABLE");
  });

  it("seeded DEMO scenario is coherent and yields the four categories", () => {
    const seed = seedDemoState();
    const amAnalysis = seed.analyses.find((a) => a.recordId === "demo-rec-am-01");
    const pmAnalysis = seed.analyses.find((a) => a.recordId === "demo-rec-pm-01");
    expect(amAnalysis?.status).toBe("COMPLETED");
    expect(pmAnalysis?.status).toBe("COMPLETED");
    const am = new Map(amAnalysis!.findings.map((f) => [f.fdiCode, f]));
    const pm = new Map(pmAnalysis!.findings.map((f) => [f.fdiCode, f]));

    // Chronologically coherent synthetic narrative (no invented findings):
    expect(am.get("18")?.presence).toBe("PRESENT"); // present in life record
    expect(pm.get("18")?.presence).toBe("ABSENT"); // documented loss post-mortem
    expect(am.get("16")?.crownVisible).toBe(false); // no crown at AM record time
    expect(pm.get("16")?.crownVisible).toBe(true); // crown placed afterwards
    expect(am.get("24")?.restorationVisible).toBe(true);
    expect(pm.get("24")?.restorationVisible).toBeNull(); // not assessable, not absent
    expect(am.get("36")?.presence).toBe("PRESENT");
    expect(pm.get("36")?.presence).toBe("UNKNOWN"); // not assessable, not absent
    expect(am.get("46")?.presence).toBe("PRESENT");
    expect(pm.has("46")).toBe(false); // omitted PM info, not dental absence

    const result = compareDemoFindings({
      caseId: "demo-case-001",
      anteMortemRecordId: "demo-rec-am-01",
      postMortemRecordId: "demo-rec-pm-01",
      amAnalysisId: amAnalysis!.analysisId,
      pmAnalysisId: pmAnalysis!.analysisId,
      amFindings: amAnalysis!.findings,
      pmFindings: pmAnalysis!.findings,
    });
    const byFdi = new Map(result.toothResults.map((t) => [t.fdiCode, t.status]));
    expect(byFdi.get("11")).toBe("CONCORDANT");
    expect(byFdi.get("16")).toBe("DISCREPANT");
    expect(byFdi.get("18")).toBe("DISCREPANT");
    expect(byFdi.get("24")).toBe("CONCORDANT");
    expect(byFdi.get("36")).toBe("NOT_ASSESSABLE");
    expect(byFdi.get("46")).toBe("INDETERMINATE");
  });

  it("is deterministic for the same inputs", () => {
    const first = compare([finding("11")], [finding("11")]);
    const second = compare([finding("11")], [finding("11")]);
    expect(first.comparisonId).toBe(second.comparisonId);
    expect(first.summary).toBe(second.summary);
  });
});
