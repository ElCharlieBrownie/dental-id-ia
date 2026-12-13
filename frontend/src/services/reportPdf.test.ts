import { describe, expect, it } from "vitest";
import { compareDemoFindings } from "./comparisonEngine";
import { fdiTeethByDentition } from "./fdiCatalog";
import { PDF_GENERATOR_VERSION, generateComparisonReportPdf } from "./reportPdf";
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

describe("generateComparisonReportPdf (T-09 DEMO)", () => {
  it("builds a valid-looking PDF with DEMO markings and FDI names", async () => {
    const comparison = compareDemoFindings({
      caseId: "demo-case-001",
      anteMortemRecordId: "demo-rec-am-01",
      postMortemRecordId: "demo-rec-pm-01",
      amAnalysisId: "demo-analysis-am-01",
      pmAnalysisId: "demo-analysis-pm-01",
      amFindings: [
        finding("16", { crownVisible: true }),
        finding("18", { presence: "ABSENT" }),
      ],
      pmFindings: [finding("16"), finding("18")],
    });

    const blob = generateComparisonReportPdf({
      comparison,
      caseReference: "DEMO-CASO-001",
      amRecord: {
        recordId: "demo-rec-am-01",
        caseId: "demo-case-001",
        personId: "demo-person-001",
        recordType: "ANTE_MORTEM",
        status: "ANALYZED",
        originalFileName: "demo-am.png",
        contentType: "image/png",
        sizeBytes: 1234,
        sha256: "a".repeat(64),
        createdAt: "2026-12-13T10:00:00.000Z",
        updatedAt: "2026-12-13T10:00:00.000Z",
      },
      pmRecord: {
        recordId: "demo-rec-pm-01",
        caseId: "demo-case-001",
        recordType: "POST_MORTEM",
        status: "ANALYZED",
        originalFileName: "demo-pm.png",
        contentType: "image/png",
        sizeBytes: 1234,
        createdAt: "2026-12-13T10:00:00.000Z",
        updatedAt: "2026-12-13T10:00:00.000Z",
      },
    });

    expect(blob.type).toBe("application/pdf");
    expect(blob.size).toBeGreaterThan(2000);
    const text = new TextDecoder().decode(await blob.arrayBuffer());
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    // Institutional DEMO marking, FDI + anatomical names, non-identification warning.
    expect(text).toContain("DEMO / SIMULADO");
    expect(text).toContain("Odontogramas AM/PM");
    expect(text).toContain("Ante mortem \\(AM\\)");
    expect(text).toContain("Post mortem \\(PM\\)");
    expect(text).toContain("(16)");
    expect(text).toContain("Endodoncia visible");
    expect(PDF_GENERATOR_VERSION).toBe("2");
    expect(text).toContain("Generador PDF: versi");
    expect(text).toContain("hallazgos por fuente");
    expect(text).toContain("Primer molar superior derecho");
    expect(text).toContain("no constituye una identificaci");
    expect(text).toContain("DEMO-CASO-001");
  });

  it("produces a structurally valid multi-page document (Kids/Contents/xref/Length)", async () => {
    const codes = fdiTeethByDentition("permanent").map((t) => t.fdiCode);
    const comparison = compareDemoFindings({
      caseId: "demo-case-001",
      anteMortemRecordId: "demo-rec-am-01",
      postMortemRecordId: "demo-rec-pm-01",
      amAnalysisId: "demo-analysis-am-01",
      pmAnalysisId: "demo-analysis-pm-01",
      amFindings: codes.map((code) => finding(code)),
      pmFindings: codes.map((code, i) =>
        finding(code, i % 5 === 0 ? { crownVisible: true } : {}),
      ),
    });
    const blob = generateComparisonReportPdf({
      comparison,
      caseReference: "DEMO-CASO-001",
    });
    const text = await blob.text();

    const count = Number(/\/Count (\d+)/.exec(text)?.[1]);
    expect(count).toBeGreaterThanOrEqual(2);

    const kidsMatch = /\/Kids \[([^\]]+)\]/.exec(text);
    expect(kidsMatch).not.toBeNull();
    const kidIds = [...kidsMatch![1].matchAll(/(\d+) 0 R/g)].map((m) => Number(m[1]));
    expect(kidIds).toHaveLength(count);

    for (const kidId of kidIds) {
      const pageObjStart = text.indexOf(`\n${kidId} 0 obj`);
      expect(pageObjStart).toBeGreaterThan(0);
      const pageObj = text.slice(pageObjStart, pageObjStart + 320);
      expect(pageObj).toContain("/Type /Page");
      expect(pageObj).toContain("/Parent 2 0 R");
      const contentId = Number(/\/Contents (\d+) 0 R/.exec(pageObj)?.[1]);
      expect(contentId).toBeGreaterThan(0);

      const contentStart = text.indexOf(`\n${contentId} 0 obj`);
      expect(contentStart).toBeGreaterThan(0);
      const lengthMatch = /\/Length (\d+)/.exec(text.slice(contentStart, contentStart + 120));
      expect(lengthMatch).not.toBeNull();
      const declared = Number(lengthMatch![1]);
      const streamStart = text.indexOf("stream\n", contentStart) + "stream\n".length;
      const streamText = text.slice(streamStart, streamStart + declared);
      expect(streamText.length).toBe(declared);
      expect(text.slice(streamStart + declared, streamStart + declared + 9)).toBe("endstream");
      expect(streamText).toContain("Tj");
    }

    // xref offsets must point exactly at each object header.
    const xrefStart = Number(/startxref\n(\d+)/.exec(text)?.[1]);
    expect(text.slice(xrefStart, xrefStart + 4)).toBe("xref");
    const xrefHeader = /xref\n0 (\d+)\n/.exec(text.slice(xrefStart));
    expect(xrefHeader).not.toBeNull();
    const total = Number(xrefHeader![1]);
    const lines = text.slice(xrefStart).split("\n");
    // lines: ["xref", "0 N", free entry, entry1, entry2, ...]
    for (let obj = 1; obj < total; obj += 1) {
      const entry = lines[2 + obj];
      const offset = Number(entry.slice(0, 10));
      expect(text.slice(offset, offset + `${obj} 0 obj`.length)).toBe(`${obj} 0 obj`);
    }
  });
});
