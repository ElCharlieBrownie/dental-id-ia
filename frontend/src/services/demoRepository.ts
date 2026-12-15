// DEMO persistence layer (localStorage) for the pre-backend phase.
//
// Boundary: components only depend on this service and the DemoState
// shape. When the real API lands (T-08), an ApiRepository implementing
// the same operations can replace this class without rewrites in views.
// All data here is fictitious DEMO data, permanently labelled SIMULADO
// in the UI; it must never hold real patients or clinical images. Only
// record metadata is stored — never image bytes.

import { PDF_GENERATOR_VERSION } from "./reportPdf";
import type {
  Analysis,
  CaseSummary,
  Comparison,
  DentalRecord,
  RecordType,
  SpecialistAnnotation,
} from "../types";

export interface DemoPerson {
  personId: string;
  caseId: string;
  displayReference: string;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  updatedAt: string;
}

export interface DemoState {
  cases: CaseSummary[];
  persons: DemoPerson[];
  records: DentalRecord[];
  /** Seeded SIMULADO analyses (demo fixtures) keyed to seed records. */
  analyses: Analysis[];
  comparisons: Comparison[];
  /** Specialist notes (separate from automatic results). */
  annotations: SpecialistAnnotation[];
  /** AWS details that could not be fetched; absent means no partial-load warning. */
  detailErrors?: Array<{ recordId: string; message: string }>;
}

export interface DemoStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const MAX_DEMO_IMAGE_BYTES = 10 * 1024 * 1024;
export const DEMO_STORAGE_KEY = "dental-id-ai:demo:v1";
const REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9\-_]*$/;

const SEED_TIME = "2026-12-13T10:00:00.000Z";

export function seedDemoState(): DemoState {
  return {
    cases: [
      {
        caseId: "demo-case-001",
        caseReference: "DEMO-CASO-001",
        description: "Arcada completa sintética A (par AM/PM de prueba)",
        status: "OPEN",
        createdAt: SEED_TIME,
        updatedAt: SEED_TIME,
      },
      {
        caseId: "demo-case-002",
        caseReference: "DEMO-CASO-002",
        description: "Arcada parcial sintética con pieza no evaluable (ejemplo)",
        status: "OPEN",
        createdAt: SEED_TIME,
        updatedAt: SEED_TIME,
      },
      {
        caseId: "demo-case-003",
        caseReference: "DEMO-CASO-003",
        description: "Ejemplo con análisis fallido por imagen no válida",
        status: "CLOSED",
        createdAt: SEED_TIME,
        updatedAt: SEED_TIME,
      },
    ],
    persons: [
      {
        personId: "demo-person-001",
        caseId: "demo-case-001",
        displayReference: "AM-DEMO-001",
        status: "ACTIVE",
        createdAt: SEED_TIME,
        updatedAt: SEED_TIME,
      },
      {
        personId: "demo-person-002",
        caseId: "demo-case-002",
        displayReference: "AM-DEMO-002",
        status: "ACTIVE",
        createdAt: SEED_TIME,
        updatedAt: SEED_TIME,
      },
    ],
    records: [
      {
        recordId: "demo-rec-am-01",
        caseId: "demo-case-001",
        personId: "demo-person-001",
        recordType: "ANTE_MORTEM",
        status: "ANALYZED",
        originalFileName: "demo-am-panoramica.png",
        contentType: "image/png",
        sizeBytes: 2_400_000,
        createdAt: SEED_TIME,
        updatedAt: SEED_TIME,
      },
      {
        recordId: "demo-rec-pm-01",
        caseId: "demo-case-001",
        personId: undefined,
        recordType: "POST_MORTEM",
        status: "ANALYZED",
        originalFileName: "demo-pm-panoramica.png",
        contentType: "image/png",
        sizeBytes: 2_300_000,
        createdAt: SEED_TIME,
        updatedAt: SEED_TIME,
      },
      {
        recordId: "demo-rec-am-02",
        caseId: "demo-case-002",
        personId: "demo-person-002",
        recordType: "ANTE_MORTEM",
        status: "PROCESSING",
        originalFileName: "demo-am-parcial.jpg",
        contentType: "image/jpeg",
        sizeBytes: 1_800_000,
        createdAt: SEED_TIME,
        updatedAt: SEED_TIME,
      },
      {
        recordId: "demo-rec-pm-03",
        caseId: "demo-case-003",
        personId: undefined,
        recordType: "POST_MORTEM",
        status: "FAILED",
        originalFileName: "demo-pm-invalida.png",
        contentType: "image/png",
        sizeBytes: 900_000,
        createdAt: SEED_TIME,
        updatedAt: SEED_TIME,
      },
    ],
    analyses: [
      {
        analysisId: "demo-analysis-am-01",
        recordId: "demo-rec-am-01",
        caseId: "demo-case-001",
        status: "COMPLETED",
        simulated: true,
        modelId: "mock-synthetic-demo",
        promptVersion: "mock-v1",
        imageQuality: {
          level: "LIMITED",
          limitations: ["SIMULADO (DEMO): hallazgos ficticios para mostrar la interfaz."],
        },
        // AM scenario (documented in life): 16 without crown yet, 18 present,
        // 24 with restoration, 36 present without endodontic treatment.
        findings: [
          { fdiCode: "11", presence: "PRESENT", restorationVisible: false, crownVisible: false, endodonticTreatmentVisible: false, confidence: "LOW", note: "SIMULADO: incisivo sin tratamientos en AM" },
          { fdiCode: "16", presence: "PRESENT", restorationVisible: false, crownVisible: false, endodonticTreatmentVisible: false, confidence: "LOW", note: "SIMULADO: molar sin corona en el registro AM" },
          { fdiCode: "18", presence: "PRESENT", restorationVisible: false, crownVisible: false, endodonticTreatmentVisible: false, confidence: "LOW", note: "SIMULADO: tercer molar presente en AM" },
          { fdiCode: "24", presence: "PRESENT", restorationVisible: true, crownVisible: false, endodonticTreatmentVisible: false, confidence: "LOW", note: "SIMULADO: restauración visible en AM" },
          { fdiCode: "36", presence: "PRESENT", restorationVisible: false, crownVisible: false, endodonticTreatmentVisible: false, confidence: "LOW", note: "SIMULADO: presente sin endodoncia en AM" },
          { fdiCode: "46", presence: "PRESENT", restorationVisible: false, crownVisible: false, endodonticTreatmentVisible: false, confidence: "LOW", note: "SIMULADO: presente en AM (omitido en PM)" },
        ],
        createdAt: SEED_TIME,
        completedAt: SEED_TIME,
      },
      {
        analysisId: "demo-analysis-pm-01",
        recordId: "demo-rec-pm-01",
        caseId: "demo-case-001",
        status: "COMPLETED",
        simulated: true,
        modelId: "mock-synthetic-demo",
        promptVersion: "mock-v1",
        imageQuality: {
          level: "LIMITED",
          limitations: ["SIMULADO (DEMO): hallazgos ficticios para mostrar la interfaz."],
        },
        // PM scenario (post-mortem exam, later than AM): crown on 16 placed
        // after the AM record; 18 lost/absent documented post-mortem; 24
        // restoration not assessable in the PM image; 36 not assessable;
        // 46 omitted from the PM analysis (missing information).
        findings: [
          { fdiCode: "11", presence: "PRESENT", restorationVisible: false, crownVisible: false, endodonticTreatmentVisible: false, confidence: "LOW", note: "SIMULADO: sin cambios observables" },
          { fdiCode: "16", presence: "PRESENT", restorationVisible: false, crownVisible: true, endodonticTreatmentVisible: false, confidence: "LOW", note: "SIMULADO: corona incorporada tras el registro AM" },
          { fdiCode: "18", presence: "ABSENT", restorationVisible: false, crownVisible: false, endodonticTreatmentVisible: false, confidence: "LOW", note: "SIMULADO: ausencia documentada en el examen PM" },
          { fdiCode: "24", presence: "PRESENT", restorationVisible: null, crownVisible: false, endodonticTreatmentVisible: false, confidence: "LOW", note: "SIMULADO: restauración no evaluable en la imagen PM" },
          { fdiCode: "36", presence: "UNKNOWN", restorationVisible: null, crownVisible: null, endodonticTreatmentVisible: null, confidence: "LOW", note: "SIMULADO: pieza no evaluable en el examen PM" },
        ],
        createdAt: SEED_TIME,
        completedAt: SEED_TIME,
      },
    ],
    comparisons: [],
    annotations: [],
  };
}

function defaultStorage(): DemoStorage {
  try {
    return window.localStorage;
  } catch {
    const memory = new Map<string, string>();
    return {
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => void memory.set(key, value),
      removeItem: (key) => void memory.delete(key),
    };
  }
}

function newId(prefix: string): string {
  const random =
    globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  return `${prefix}-${random}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function stripObsoleteReportMarks(comparisons: Comparison[]): Comparison[] {
  return comparisons.map((c) =>
    c.reportGeneratedAt && c.reportGeneratorVersion !== PDF_GENERATOR_VERSION
      ? { ...c, reportGeneratedAt: undefined, reportGeneratorVersion: undefined }
      : c,
  );
}

function isDemoState(value: unknown): value is DemoState {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as DemoState;
  return (
    Array.isArray(candidate.cases) &&
    Array.isArray(candidate.persons) &&
    Array.isArray(candidate.records)
  );
}

export class DemoRepository {
  private state: DemoState;

  constructor(private readonly storage: DemoStorage = defaultStorage()) {
    const loaded = this.load();
    this.state = loaded ?? seedDemoState();
    // Persist back (also writes the migrated shape, if any) so the
    // upgraded state is what subsequent loads read.
    this.persist();
  }

  private load(): DemoState | null {
    try {
      const raw = this.storage.getItem(DEMO_STORAGE_KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      if (!isDemoState(parsed)) return null;
      const migrated: DemoState = {
        ...parsed,
        analyses: parsed.analyses ?? [],
        comparisons: stripObsoleteReportMarks(parsed.comparisons ?? []),
        annotations: parsed.annotations ?? [],
      };
      // Migration (T-07 bugfix): states saved before seeded analyses
      // existed (no `analyses` field, or normalized to []) lost the seed
      // analyses even though the seed records were present. Re-inject
      // the seed analyses for seed records that still exist. Records
      // without a COMPLETED analysis are still rejected downstream.
      if (migrated.analyses.length === 0) {
        const seedAnalyses = seedDemoState().analyses.filter((seed) =>
          migrated.records.some((r) => r.recordId === seed.recordId),
        );
        if (seedAnalyses.length > 0) migrated.analyses = seedAnalyses;
      }
      return migrated;
    } catch {
      return null;
    }
  }

  private persist(): void {
    try {
      this.storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Storage unavailable (private mode): DEMO data stays in memory only.
    }
  }

  getState(): DemoState {
    return JSON.parse(JSON.stringify(this.state)) as DemoState;
  }

  saveComparison(comparison: Comparison): Comparison {
    const exists = this.state.comparisons.some(
      (c) => c.comparisonId === comparison.comparisonId,
    );
    this.state = {
      ...this.state,
      comparisons: exists
        ? this.state.comparisons.map((c) =>
            c.comparisonId === comparison.comparisonId ? comparison : c,
          )
        : [comparison, ...this.state.comparisons],
    };
    this.persist();
    return comparison;
  }

  addAnnotation(input: {
    comparisonId: string;
    caseId: string;
    fdiCode: string | null;
    text: string;
    authorRef?: string;
  }): SpecialistAnnotation {
    if (!this.state.comparisons.some((c) => c.comparisonId === input.comparisonId)) {
      throw new Error("La comparación indicada no existe en los datos DEMO.");
    }
    const text = input.text.trim();
    if (!text) throw new Error("La anotación no puede estar vacía.");
    if (text.length > 1000) throw new Error("La anotación supera los 1000 caracteres.");
    const authorRef = input.authorRef?.trim() ? input.authorRef.trim() : "OPERADOR-DEMO";
    const timestamp = nowIso();
    const annotation: SpecialistAnnotation = {
      annotationId: newId("annotation"),
      comparisonId: input.comparisonId,
      caseId: input.caseId,
      fdiCode: input.fdiCode,
      text,
      authorRef,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.state = { ...this.state, annotations: [annotation, ...this.state.annotations] };
    this.persist();
    return annotation;
  }

  deleteAnnotation(annotationId: string): void {
    if (!this.state.annotations.some((a) => a.annotationId === annotationId)) {
      throw new Error("Anotación DEMO no encontrada.");
    }
    this.state = {
      ...this.state,
      annotations: this.state.annotations.filter((a) => a.annotationId !== annotationId),
    };
    this.persist();
  }

  markReportGenerated(comparisonId: string, generatedAt: string): void {
    this.state = {
      ...this.state,
      comparisons: this.state.comparisons.map((c) =>
        c.comparisonId === comparisonId
          ? {
              ...c,
              reportGeneratedAt: generatedAt,
              reportGeneratorVersion: PDF_GENERATOR_VERSION,
            }
          : c,
      ),
    };
    this.persist();
  }

  /**
   * Removes download marks left by older PDF generator versions.
   * Comparisons and records are kept; only the stale "generated" flag
   * is cleared so obsolete reports are never presented as current.
   * (Files already downloaded to the user's device cannot be deleted
   * by the app — this only cleans the DEMO history held locally.)
   * Returns how many marks were cleared.
   */
  clearObsoleteReportHistory(): number {
    const cleaned = stripObsoleteReportMarks(this.state.comparisons);
    const cleared = cleaned.filter(
      (c, i) => c.reportGeneratedAt !== this.state.comparisons[i].reportGeneratedAt,
    ).length;
    if (cleared > 0) {
      this.state = { ...this.state, comparisons: cleaned };
      this.persist();
    }
    return cleared;
  }

  resetDemoData(): DemoState {
    this.state = seedDemoState();
    this.persist();
    return this.getState();
  }

  createCase(input: { caseReference: string; description?: string }): CaseSummary {
    const caseReference = input.caseReference.trim();
    if (!caseReference) throw new Error("La referencia interna es obligatoria.");
    if (!REFERENCE_PATTERN.test(caseReference)) {
      throw new Error("La referencia solo puede contener letras, números, guiones y guiones bajos, sin espacios.");
    }
    if (this.state.cases.some((c) => c.caseReference === caseReference)) {
      throw new Error("Ya existe un expediente DEMO con esa referencia interna.");
    }
    const timestamp = nowIso();
    const created: CaseSummary = {
      caseId: newId("case"),
      caseReference,
      description: input.description?.trim() ? input.description.trim() : undefined,
      status: "OPEN",
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.state = { ...this.state, cases: [created, ...this.state.cases] };
    this.persist();
    return created;
  }

  updateCase(
    caseId: string,
    patch: { description?: string; status?: "OPEN" | "CLOSED" },
  ): CaseSummary {
    const index = this.state.cases.findIndex((c) => c.caseId === caseId);
    if (index < 0) throw new Error("Expediente DEMO no encontrado.");
    const current = this.state.cases[index];
    const updated: CaseSummary = {
      ...current,
      description: patch.description?.trim() ? patch.description.trim() : undefined,
      status: patch.status ?? current.status,
      updatedAt: nowIso(),
    };
    const cases = [...this.state.cases];
    cases[index] = updated;
    this.state = { ...this.state, cases };
    this.persist();
    return updated;
  }

  deleteCase(caseId: string): void {
    if (!this.state.cases.some((c) => c.caseId === caseId)) {
      throw new Error("Expediente DEMO no encontrado.");
    }
    const removedRecordIds = new Set(
      this.state.records.filter((r) => r.caseId === caseId).map((r) => r.recordId),
    );
    this.state = {
      cases: this.state.cases.filter((c) => c.caseId !== caseId),
      persons: this.state.persons.filter((p) => p.caseId !== caseId),
      records: this.state.records.filter((r) => r.caseId !== caseId),
      analyses: this.state.analyses.filter((a) => !removedRecordIds.has(a.recordId)),
      comparisons: this.state.comparisons.filter((c) => c.caseId !== caseId),
      annotations: this.state.annotations.filter((a) => a.caseId !== caseId),
    };
    this.persist();
  }

  createPerson(caseId: string, displayReferenceRaw: string): DemoPerson {
    const caseFile = this.state.cases.find((c) => c.caseId === caseId);
    if (!caseFile) throw new Error("Expediente DEMO no encontrado.");
    if (caseFile.status === "CLOSED") {
      throw new Error("El expediente DEMO está cerrado y no admite nuevas asociaciones.");
    }
    const displayReference = displayReferenceRaw.trim();
    if (!displayReference) throw new Error("La referencia de la persona AM es obligatoria.");
    if (!REFERENCE_PATTERN.test(displayReference)) {
      throw new Error("La referencia solo puede contener letras, números, guiones y guiones bajos, sin espacios.");
    }
    if (
      this.state.persons.some(
        (p) => p.caseId === caseId && p.displayReference === displayReference,
      )
    ) {
      throw new Error("Ya existe una persona AM DEMO con esa referencia en este expediente.");
    }
    const timestamp = nowIso();
    const person: DemoPerson = {
      personId: newId("person"),
      caseId,
      displayReference,
      status: "ACTIVE",
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.state = { ...this.state, persons: [...this.state.persons, person] };
    this.persist();
    return person;
  }

  createRecord(input: {
    caseId: string;
    recordType: RecordType;
    personId?: string | null;
    originalFileName: string;
    contentType: "image/jpeg" | "image/png";
    sizeBytes: number;
    sha256?: string;
    status?: DentalRecord["status"];
  }): DentalRecord {
    const caseFile = this.state.cases.find((c) => c.caseId === input.caseId);
    if (!caseFile) throw new Error("Seleccione un expediente DEMO válido.");
    if (caseFile.status === "CLOSED") {
      throw new Error("El expediente DEMO está cerrado y no admite nuevas asociaciones.");
    }

    let personId: string | undefined;
    if (input.recordType === "ANTE_MORTEM") {
      if (!input.personId) {
        throw new Error("Un registro AM debe asociarse a una persona AM del expediente.");
      }
      const person = this.state.persons.find(
        (p) => p.personId === input.personId && p.caseId === input.caseId,
      );
      if (!person) {
        throw new Error("La persona AM seleccionada no pertenece a este expediente.");
      }
      personId = person.personId;
    } else if (input.personId) {
      throw new Error(
        "Un registro PM es un candidato no identificado: no debe asociarse a una persona AM.",
      );
    }

    const fileName = input.originalFileName.trim();
    if (!fileName) throw new Error("El nombre del archivo es obligatorio.");
    if (fileName.includes("/") || fileName.includes("\\")) {
      throw new Error("El nombre del archivo no puede contener rutas.");
    }
    if (!Number.isFinite(input.sizeBytes) || input.sizeBytes < 1) {
      throw new Error("Indique un tamaño de archivo válido mayor que 0 MB.");
    }
    if (input.sizeBytes > MAX_DEMO_IMAGE_BYTES) {
      throw new Error("El archivo DEMO supera el máximo de 10 MB.");
    }

    const timestamp = nowIso();
    const record: DentalRecord = {
      recordId: newId("record"),
      caseId: input.caseId,
      personId,
      recordType: input.recordType,
      status: input.status ?? "PENDING_UPLOAD",
      originalFileName: fileName,
      contentType: input.contentType,
      sizeBytes: Math.round(input.sizeBytes),
      sha256: input.sha256,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.state = { ...this.state, records: [record, ...this.state.records] };
    this.persist();
    return record;
  }

  /**
   * Local DEMO "upload": validates the selected file, computes its
   * SHA-256 in the browser and registers only metadata (status UPLOADED).
   * The file bytes never leave the machine and are never persisted.
   * crypto.subtle needs a secure context (localhost counts); when it is
   * unavailable the record is registered without sha256.
   */
  async createRecordFromFile(input: {
    caseId: string;
    recordType: RecordType;
    personId?: string | null;
    file: File;
  }): Promise<DentalRecord> {
    const contentType = resolveImageContentType(input.file);
    if (input.file.size > MAX_DEMO_IMAGE_BYTES) {
      throw new Error("El archivo DEMO supera el máximo de 10 MB.");
    }
    const sha256 = await computeFileSha256(input.file).catch(() => undefined);
    if (
      sha256 &&
      this.state.records.some(
        (r) => r.caseId === input.caseId && r.sha256 === sha256,
      )
    ) {
      throw new Error(
        "Ya existe una evidencia DEMO con el mismo contenido (SHA-256) en este expediente.",
      );
    }
    return this.createRecord({
      caseId: input.caseId,
      recordType: input.recordType,
      personId: input.personId,
      originalFileName: input.file.name,
      contentType,
      sizeBytes: input.file.size,
      sha256,
      status: "UPLOADED",
    });
  }
}

export function resolveImageContentType(
  file: File,
): "image/jpeg" | "image/png" {
  const byExtension = (name: string): "image/jpeg" | "image/png" | null => {
    const lower = name.toLowerCase();
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    return null;
  };
  const fromType =
    file.type === "image/png" || file.type === "image/jpeg" ? file.type : null;
  const fromExtension = byExtension(file.name);
  if (!fromExtension) {
    throw new Error("Formato no admitido: utilice una imagen JPEG o PNG.");
  }
  if (fromType && fromType !== fromExtension) {
    throw new Error("El tipo del archivo no coincide con su extensión (JPEG/PNG).");
  }
  return fromExtension;
}

export async function computeFileSha256(file: File): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("WebCrypto no disponible en este contexto.");
  const digest = await subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
