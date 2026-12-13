// Local DEMO PDF report generator (T-09).
//
// Builds a real, downloadable PDF 1.4 document entirely in the browser
// (no external libraries, no network). All content is DEMO/SIMULADO and
// the document states it does not constitute a human identification.

import type { Analysis, Comparison, DentalRecord } from "../types";
import { formatFdiLabel } from "./fdiCatalog";

/** Generator version stamped on each download; bump on layout changes. */
export const PDF_GENERATOR_VERSION = "2";

export interface ReportContext {
  comparison: Comparison;
  caseReference: string;
  amRecord?: DentalRecord;
  pmRecord?: DentalRecord;
  amAnalysis?: Analysis;
  pmAnalysis?: Analysis;
}

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 48;
const CONTENT_W = PAGE_W - MARGIN * 2;
const INK = "0.07 0.16 0.20";
const PETROL = "0.05 0.23 0.28";
const MUTED = "0.38 0.46 0.51";
const TEAL = "0.05 0.58 0.53";

const WINANSI_ESCAPES: Record<string, string> = {
  "á": "\\341", "é": "\\351", "í": "\\355", "ó": "\\363", "ú": "\\372", "ñ": "\\361", "ü": "\\374",
  "Á": "\\301", "É": "\\311", "Í": "\\315", "Ó": "\\323", "Ú": "\\332", "Ñ": "\\321",
  "¡": "\\241", "¿": "\\277", "—": "\\227", "·": "\\267", "•": "\\225", "×": "\\327",
};

function escapePdfText(text: string): string {
  let out = "";
  for (const ch of text) {
    if (ch === "\\") out += "\\\\";
    else if (ch === "(") out += "\\(";
    else if (ch === ")") out += "\\)";
    else if (WINANSI_ESCAPES[ch]) out += WINANSI_ESCAPES[ch];
    else if ((ch.codePointAt(0) ?? 0) > 127) out += "?";
    else out += ch;
  }
  return out;
}

function wrapText(text: string, size: number): string[] {
  const maxChars = Math.max(24, Math.floor(CONTENT_W / (size * 0.52)));
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const chunks: string[] = [];
    let rest = word;
    while (rest.length > maxChars) {
      chunks.push(rest.slice(0, maxChars));
      rest = rest.slice(maxChars);
    }
    if (rest) chunks.push(rest);
    for (const chunk of chunks) {
      if (!current) current = chunk;
      else if (current.length + 1 + chunk.length <= maxChars) current += ` ${chunk}`;
      else {
        lines.push(current);
        current = chunk;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

function formatValue(value: boolean | string | null | undefined): string {
  if (value === null || value === undefined) return "-";
  if (typeof value === "boolean") return value ? "Visible" : "No visible";
  if (value === "PRESENT") return "Presente";
  if (value === "ABSENT") return "Ausente";
  if (value === "UNKNOWN") return "Desconocida";
  return String(value);
}

const TOOTH_STATUS_LABELS: Record<string, string> = {
  CONCORDANT: "Concordante",
  DISCREPANT: "Discrepante",
  INDETERMINATE: "Indeterminada",
  NOT_ASSESSABLE: "No evaluable",
};

const CHAR_STATUS_LABELS: Record<string, string> = {
  CONCORDANT: "Concordante",
  DISCORDANT: "Discordante",
  INDETERMINATE: "Indeterminada",
  NOT_COMPARABLE: "No comparable",
};

const CHAR_LABELS: Record<string, string> = {
  presence: "Presencia",
  restorationVisible: "Restauración visible",
  crownVisible: "Corona visible",
  endodonticTreatmentVisible: "Endodoncia visible",
};

class PdfBuilder {
  private streams: string[] = [];
  private y = PAGE_H - 150;

  constructor() {
    this.streams.push("");
  }

  private append(op: string) {
    this.streams[this.streams.length - 1] += `${op}\n`;
  }

  newPage() {
    this.streams.push("");
    this.y = PAGE_H - 64;
  }

  private ensureSpace(height: number) {
    if (this.y - height < 64) this.newPage();
  }

  rect(x: number, yBottom: number, w: number, h: number, color: string) {
    this.append(`${color} rg ${x} ${yBottom} ${w} ${h} re f`);
  }

  textAt(text: string, x: number, y: number, size: number, bold: boolean, color: string) {
    this.append(
      `BT /F${bold ? 2 : 1} ${size} Tf ${color} rg ${x} ${y} Td (${escapePdfText(text)}) Tj ET`,
    );
  }

  line(text: string, size = 10, bold = false, color = INK, gapBefore = 5) {
    for (const wrapped of wrapText(text, size)) {
      this.ensureSpace(size + 4);
      this.y -= gapBefore;
      this.textAt(wrapped, MARGIN, this.y, size, bold, color);
      this.y -= size + 3;
      gapBefore = 1;
    }
  }

  heading(text: string) {
    this.ensureSpace(34);
    this.y -= 16;
    this.textAt(text, MARGIN, this.y, 13, true, PETROL);
    this.y -= 6;
    this.rect(MARGIN, this.y, CONTENT_W, 2, TEAL);
    this.y -= 10;
  }

  bullet(text: string, size = 9.5) {
    this.line(`- ${text}`, size, false, INK, 3);
  }

  coverBand() {
    this.rect(0, PAGE_H - 118, PAGE_W, 118, PETROL);
    this.textAt("Dental ID AI", MARGIN, PAGE_H - 62, 24, true, "1 1 1");
    this.textAt(
      "Informe comparativo odontológico forense",
      MARGIN,
      PAGE_H - 88,
      12,
      false,
      "0.82 0.95 0.92",
    );
    this.textAt("DEMO / SIMULADO", PAGE_W - 205, PAGE_H - 62, 13, true, "0.37 0.92 0.83");
    this.y = PAGE_H - 150;
    // Amber DEMO banner
    this.rect(MARGIN, this.y - 30, CONTENT_W, 30, "1 0.95 0.82");
    this.textAt(
      "DOCUMENTO DEMO / SIMULADO — SIN VALOR CLÍNICO NI PERICIAL REAL",
      MARGIN + 10,
      this.y - 20,
      10,
      true,
      "0.43 0.29 0.05",
    );
    this.y -= 44;
  }

  table(headers: string[], rows: string[][], colWidths: number[]) {
    const rowHeight = (cells: string[]) =>
      Math.max(...cells.map((c) => wrapText(c, 8.5).length)) * 11 + 7;
    const drawRow = (cells: string[], bold: boolean, shaded: boolean) => {
      const height = rowHeight(cells);
      this.ensureSpace(height + 4);
      if (shaded) this.rect(MARGIN, this.y - height + 9, CONTENT_W, height, "0.90 0.96 0.94");
      let x = MARGIN;
      cells.forEach((cell, i) => {
        const width = colWidths[i];
        const cellLines = wrapText(cell, 8.5);
        cellLines.forEach((cellLine, li) => {
          this.textAt(cellLine, x + 4, this.y - li * 11, 8.5, bold, bold ? PETROL : INK);
        });
        x += width;
      });
      this.y -= height;
    };
    drawRow(headers, true, true);
    for (const row of rows) drawRow(row, false, false);
    this.y -= 6;
  }

  textCentered(text: string, cx: number, y: number, size: number, bold: boolean, color: string) {
    const width = text.length * size * 0.55;
    this.textAt(text, cx - width / 2, y, size, bold, color);
  }

  rectFillStroke(x: number, yBottom: number, w: number, h: number, fill: string, stroke: string) {
    this.append(`${fill} rg ${stroke} RG 1.1 w ${x} ${yBottom} ${w} ${h} re B`);
  }

  odontogram(
    title: string,
    findingsByFdi: ReadonlyMap<
      string,
      {
        presence: string;
        restorationVisible: boolean | null;
        crownVisible: boolean | null;
        endodonticTreatmentVisible: boolean | null;
      }
    >,
  ) {
    // Source odontogram: colours/marks come ONLY from this source's own
    // recorded findings. T-07 results live in the summary/table sections.
    const neutral = { fill: "1 1 1", stroke: "0.76 0.82 0.80" };
    const upper = ["18", "17", "16", "15", "14", "13", "12", "11", "21", "22", "23", "24", "25", "26", "27", "28"];
    const lower = ["48", "47", "46", "45", "44", "43", "42", "41", "31", "32", "33", "34", "35", "36", "37", "38"];
    const step = CONTENT_W / 16;
    const toothW = (code: string) => {
      const position = Number(code[1]);
      return position <= 3 ? 18 : position <= 5 ? 21 : 24;
    };
    const drawRow = (codes: string[], rectBottom: number) => {
      codes.forEach((code, i) => {
        const w = toothW(code);
        const cx = MARGIN + step * (i + 0.5);
        const x = cx - w / 2;
        const h = 24;
        const cy = rectBottom + h / 2;
        const finding = findingsByFdi.get(code);
        const present = finding?.presence === "PRESENT";
        const absent = finding?.presence === "ABSENT";
        const unknown = finding?.presence === "UNKNOWN";
        const base = present
          ? { fill: "0.97 0.95 0.89", stroke: "0.42 0.49 0.45" }
          : absent
            ? { fill: "0.97 0.98 0.98", stroke: "0.56 0.64 0.60" }
            : unknown
              ? { fill: "0.91 0.93 0.94", stroke: "0.48 0.54 0.58" }
              : neutral;
        if (absent) this.append("[5 3] 0 d");
        this.rectFillStroke(x, rectBottom, w, h, base.fill, base.stroke);
        if (absent) this.append("[] 0 d");
        if (absent) this.textCentered("×", cx, cy - 4, 11, true, "0.48 0.54 0.58");
        if (unknown) this.textCentered("?", cx, cy - 4, 11, true, "0.36 0.42 0.48");
        if (present && finding) {
          if (finding.restorationVisible === true) {
            const r = 4.2;
            const k = r * 0.5523;
            this.append(
              `1 1 1 rg 0.25 0.33 0.37 RG 1 w ${cx + r} ${cy} m ${cx + r} ${cy + k} ${cx + k} ${cy + r} ${cx} ${cy + r} c ${cx - k} ${cy + r} ${cx - r} ${cy + k} ${cx - r} ${cy} c ${cx - r} ${cy - k} ${cx - k} ${cy - r} ${cx} ${cy - r} c ${cx + k} ${cy - r} ${cx + r} ${cy - k} ${cx + r} ${cy} c h B`,
            );
          }
          if (finding.crownVisible === true) {
            this.append(`${TEAL} RG 2.2 w ${x + 3} ${rectBottom + 3} ${w - 6} ${h - 6} re S`);
          }
          if (finding.endodonticTreatmentVisible === true) {
            const dx = w * 0.16;
            this.append(
              `0.48 0.29 0.13 RG 1.4 w ${cx - dx} ${rectBottom + 4} m ${cx - dx} ${rectBottom + h - 4} l ${cx + dx} ${rectBottom + 4} m ${cx + dx} ${rectBottom + h - 4} l S`,
            );
          }
          if (
            finding.restorationVisible === null ||
            finding.crownVisible === null ||
            finding.endodonticTreatmentVisible === null
          ) {
            this.textCentered("?", x + w - 5, rectBottom + h - 9, 8, true, "0.54 0.35 0.07");
          }
        }
        this.textCentered(code, cx, rectBottom - 10, 7.5, false, MUTED);
      });
    };

    this.ensureSpace(150);
    this.y -= 14;
    this.textAt(title, MARGIN, this.y, 11, true, PETROL);
    this.y -= 12;
    this.textAt("Superior", MARGIN, this.y, 8, false, MUTED);
    this.y -= 26;
    const upperBottom = this.y;
    drawRow(upper, upperBottom);
    this.y = upperBottom - 22;
    this.textAt("Inferior", MARGIN, this.y, 8, false, MUTED);
    this.y -= 26;
    const lowerBottom = this.y;
    drawRow(lower, lowerBottom);
    this.y = lowerBottom - 24;
  }

  odontogramLegend() {
    // Findings legend (per source), NOT the T-07 result categories.
    const items: Array<{ label: string; kind: string }> = [
      { label: "Presente documentada", kind: "present" },
      { label: "Ausencia documentada", kind: "absent" },
      { label: "Desconocida / no evaluable", kind: "unknown" },
      { label: "Sin información registrada", kind: "none" },
      { label: "Restauración visible", kind: "restoration" },
      { label: "Corona visible", kind: "crown" },
      { label: "Endodoncia visible", kind: "endo" },
    ];
    this.ensureSpace(34);
    this.y -= 8;
    let x = MARGIN;
    for (const item of items) {
      const width = 18 + item.label.length * 4.4 + 12;
      if (x + width > MARGIN + CONTENT_W) {
        x = MARGIN;
        this.y -= 15;
      }
      const base =
        item.kind === "present" || item.kind === "restoration" || item.kind === "crown" || item.kind === "endo"
          ? { fill: "0.97 0.95 0.89", stroke: "0.42 0.49 0.45" }
          : item.kind === "absent"
            ? { fill: "0.97 0.98 0.98", stroke: "0.56 0.64 0.60" }
            : item.kind === "unknown"
              ? { fill: "0.91 0.93 0.94", stroke: "0.48 0.54 0.58" }
              : { fill: "1 1 1", stroke: "0.76 0.82 0.80" };
      if (item.kind === "absent") this.append("[5 3] 0 d");
      this.rectFillStroke(x, this.y - 9, 14, 10, base.fill, base.stroke);
      if (item.kind === "absent") this.append("[] 0 d");
      if (item.kind === "absent") this.textCentered("×", x + 7, this.y - 6, 9, true, "0.48 0.54 0.58");
      if (item.kind === "unknown") this.textCentered("?", x + 7, this.y - 6, 9, true, "0.36 0.42 0.48");
      if (item.kind === "restoration") {
        this.append(`1 1 1 rg 0.25 0.33 0.37 RG 0.9 w ${x + 7} ${this.y - 4} 5 5 re B`);
      }
      if (item.kind === "crown") {
        this.append(`${TEAL} RG 1.8 w ${x + 3} ${this.y - 7} 8 6 re S`);
      }
      if (item.kind === "endo") {
        this.append(
          `0.48 0.29 0.13 RG 1.2 w ${x + 5} ${this.y - 8} m ${x + 5} ${this.y - 1} l ${x + 9} ${this.y - 8} m ${x + 9} ${this.y - 1} l S`,
        );
      }
      this.textAt(item.label, x + 18, this.y - 1, 8, false, INK);
      x += width;
    }
    this.y -= 16;
  }

  finish(): string[] {
    this.streams.forEach((_, index) => {
      const page = index + 1;
      this.streams[index] +=
        `0.80 0.85 0.84 rg ${MARGIN} 44 ${CONTENT_W} 1 re f\n` +
        `BT /F1 7.5 Tf ${MUTED} rg ${MARGIN} 32 Td (Dental ID AI - DEMO/SIMULADO - No constituye identificacion humana - Pagina ${page}) Tj ET\n`;
    });
    return this.streams;
  }
}

function recordLines(label: string, record: DentalRecord | undefined, analysis: Analysis | undefined): string[] {
  if (!record) return [`${label}: sin registro localizado en los datos DEMO.`];
  const lines = [
    `${label}: ${record.recordId} (${record.originalFileName})`,
    `  Estado del registro: ${record.status} · Tamaño: ${record.sizeBytes} bytes · Tipo: ${record.contentType}`,
  ];
  if (record.sha256) lines.push(`  SHA-256: ${record.sha256}`);
  if (analysis) {
    lines.push(
      `  Análisis: ${analysis.analysisId} · Estado: ${analysis.status} · Modelo: ${analysis.modelId ?? "-"} · Prompt: ${analysis.promptVersion ?? "-"} · Simulado: ${analysis.simulated ? "SI (SIMULADO)" : "NO"}`,
    );
  }
  return lines;
}

export function generateComparisonReportPdf(ctx: ReportContext): Blob {
  const { comparison, caseReference, amRecord, pmRecord, amAnalysis, pmAnalysis } = ctx;
  const b = new PdfBuilder();
  b.coverBand();

  b.line(
    "Advertencia: este informe es una demostración local con datos SIMULADOS. No constituye una identificación humana ni un informe pericial real. Toda decisión requiere revisión por un especialista forense.",
    10.5,
    true,
    "0.43 0.29 0.05",
  );

  b.heading("Expediente y registros comparados");
  b.line(`Expediente (DEMO): ${caseReference}`);
  b.line(`Comparación: ${comparison.comparisonId}`);
  b.line(`Fecha de comparación: ${comparison.createdAt}`);
  b.line(`Motor determinista: versión ${comparison.engineVersion}`);
  for (const line of recordLines("Registro AM (ante mortem)", amRecord, amAnalysis)) b.line(line, 9.5);
  for (const line of recordLines("Registro PM (post mortem)", pmRecord, pmAnalysis)) b.line(line, 9.5);

  b.heading("Metodología");
  b.line(
    "Comparación determinista por pares AM/PM elegidos explícitamente por el especialista, pieza FDI a pieza y característica a característica (presencia, restauración visible, corona visible, endodoncia visible). No interviene ningún modelo generativo en la comparación, no hay búsqueda automática de candidatos y no se asignan pesos ni probabilidades de identidad.",
  );
  b.line(
    "Los análisis utilizados proceden del modo SIMULADO (mock) en esta demostración: sus hallazgos son ficticios y no observaciones clínicas reales.",
  );

  b.heading("Resultados");
  if (comparison.summary) b.line(comparison.summary);
  b.line(
    `Piezas: ${comparison.counts.concordant} concordantes, ${comparison.counts.discrepant} discrepantes, ${comparison.counts.indeterminate} indeterminadas, ${comparison.counts.notAssessable} no evaluables.`,
  );
  if (comparison.characteristicCounts) {
    b.line(
      `Características: ${comparison.characteristicCounts.concordant} concordantes, ${comparison.characteristicCounts.discordant} discordantes, ${comparison.characteristicCounts.indeterminate} indeterminadas, ${comparison.characteristicCounts.notComparable} no comparables.`,
    );
  }

  b.heading("Odontogramas AM/PM (hallazgos por fuente)");
  b.line(
    "Cada esquema muestra solo los hallazgos registrados en su propia fuente; sin información registrada no se infiere ausencia. El resumen determinista T-07 está en la sección Resultados y en la tabla siguiente.",
    9.5,
  );
  const amFindingsByFdi = new Map((amAnalysis?.findings ?? []).map((f) => [f.fdiCode, f]));
  const pmFindingsByFdi = new Map((pmAnalysis?.findings ?? []).map((f) => [f.fdiCode, f]));
  b.odontogram("Ante mortem (AM)", amFindingsByFdi);
  b.odontogram("Post mortem (PM)", pmFindingsByFdi);
  b.odontogramLegend();

  b.heading("Tabla por pieza FDI");
  b.table(
    ["FDI", "Nombre anatómico", "Resultado", "Discordantes"],
    comparison.toothResults.map((tooth) => [
      tooth.fdiCode,
      tooth.anatomicalName ?? formatFdiLabel(tooth.fdiCode).slice(tooth.fdiCode.length + 3),
      TOOTH_STATUS_LABELS[tooth.status] ?? tooth.status,
      tooth.discrepantCharacteristics.length
        ? tooth.discrepantCharacteristics
            .map((name) => CHAR_LABELS[name] ?? name)
            .join(", ")
        : "-",
    ]),
    [44, 215, 95, 145],
  );

  b.heading("Detalle y justificación por característica");
  if (comparison.toothResults.length === 0) {
    b.line(
      "Sin piezas registradas en los análisis: no hay características comparables. Esto no equivale a una identificación ni a una exclusión.",
    );
  }
  for (const tooth of comparison.toothResults) {
    b.line(formatFdiLabel(tooth.fdiCode), 10.5, true, PETROL, 10);
    for (const item of tooth.characteristics) {
      b.line(
        `${CHAR_LABELS[item.characteristic] ?? item.characteristic} [${CHAR_STATUS_LABELS[item.status] ?? item.status}]: AM=${formatValue(item.amValue)}, PM=${formatValue(item.pmValue)}. ${item.justification}`,
        9,
      );
    }
  }

  b.heading("Limitaciones");
  for (const limitation of comparison.limitations ?? []) b.bullet(limitation);
  b.bullet(
    "La validez del resultado está acotada por la calidad de los análisis de entrada; en esta demostración son simulados (mock).",
  );

  b.heading("Trazabilidad");
  b.line(`Expediente DEMO: ${caseReference} (${comparison.caseId ?? "-"})`);
  b.line(`Registros: AM ${comparison.anteMortemRecordId} · PM ${comparison.postMortemRecordId}`);
  b.line(`Análisis: AM ${comparison.amAnalysisId ?? "-"} · PM ${comparison.pmAnalysisId ?? "-"}`);
  b.line(
    `Modelo/prompts: ${amAnalysis?.modelId ?? "-"} / ${amAnalysis?.promptVersion ?? "-"} (AM); ${pmAnalysis?.modelId ?? "-"} / ${pmAnalysis?.promptVersion ?? "-"} (PM); simulado: ${comparison.simulated ? "SI" : "NO"}.`,
  );
  b.line(`Motor: versión ${comparison.engineVersion} · Comparación: ${comparison.comparisonId}`);
  b.line(`Generador PDF: versión ${PDF_GENERATOR_VERSION} (DEMO)`);

  b.heading("Advertencia final");
  b.line(
    comparison.warning ??
      "Advertencia: esta comparación no constituye una identificación. Requiere revisión y decisión exclusiva de un especialista forense.",
    10.5,
    true,
    "0.43 0.29 0.05",
  );
  b.line("Fin del informe DEMO.", 9, false, MUTED);

  const streams = b.finish();
  return assemblePdf(streams);
}

function assemblePdf(streams: string[]): Blob {
  // Object numbering (interleaved, must match the physical layout below):
  //   1 Catalog, 2 Pages, 3 Font regular, 4 Font bold,
  //   then per page i: Page object (5 + 2i), Contents stream (6 + 2i).
  // (Bug fix T-09: Kids/Contents previously assumed blocked numbering,
  // which corrupted every multi-page document.)
  const encoder = new TextEncoder();
  const pageId = (i: number) => 5 + 2 * i;
  const contentId = (i: number) => 6 + 2 * i;

  const objects: string[] = [];
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push(
    `<< /Type /Pages /Kids [${streams.map((_, i) => `${pageId(i)} 0 R`).join(" ")}] /Count ${streams.length} >>`,
  );
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  streams.forEach((stream, i) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId(i)} 0 R >>`,
    );
    const byteLength = encoder.encode(stream).length;
    objects.push(`<< /Length ${byteLength} >>\nstream\n${stream}endstream`);
  });

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const push = (text: string) => {
    const bytes = encoder.encode(text);
    chunks.push(bytes);
    byteLength += bytes.length;
  };

  push("%PDF-1.4\n");
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(byteLength);
    push(`${i + 1} 0 obj\n${body}\nendobj\n`);
  });
  const xrefStart = byteLength;
  push(`xref\n0 ${objects.length + 1}\n`);
  push("0000000000 65535 f \n");
  for (const offset of offsets) {
    push(`${String(offset).padStart(10, "0")} 00000 n \n`);
  }
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);

  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}
