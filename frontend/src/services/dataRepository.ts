// Data-mode adapters (T-10.1): DEMO (localStorage) and AWS (REST API).
//
// Views depend only on DentalDataRepository + DemoState snapshots, so the
// API adapter can replace the DEMO one without component rewrites. The
// AWS adapter talks exclusively to the deployed backend's real routes
// (no invented endpoints) and uploads files directly to S3 through the
// backend-issued presigned URL. Analysis in AWS mode runs on the server
// (currently ANALYSIS_MODE=mock: results are SIMULADO, never real AI).

import { ApiClientError, getApiBaseUrl } from "./api";
import { compareDemoFindings } from "./comparisonEngine";
import {
  DemoRepository,
  computeFileSha256,
  resolveImageContentType,
  type DemoPerson,
  type DemoState,
} from "./demoRepository";
import { PDF_GENERATOR_VERSION } from "./reportPdf";
import type {
  Analysis,
  CaseSummary,
  Comparison,
  DentalRecord,
  RecordType,
  SpecialistAnnotation,
} from "../types";

export type DataMode = "demo" | "aws";

export interface CreateRecordFileInput {
  caseId: string;
  recordType: RecordType;
  personId?: string | null;
  file: File;
}

export interface DentalDataRepository {
  readonly mode: DataMode;
  getState(): DemoState;
  load(options?: { signal?: AbortSignal; detailsOnly?: boolean }): Promise<DemoState>;
  getCase(caseId: string): Promise<CaseSummary>;
  createCase(input: { caseReference: string; description?: string }): Promise<CaseSummary>;
  updateCase(
    caseId: string,
    patch: { description?: string; status?: "OPEN" | "CLOSED" },
  ): Promise<CaseSummary>;
  deleteCase(caseId: string): Promise<void>;
  createPerson(caseId: string, displayReference: string): Promise<DemoPerson>;
  createRecordFromFile(input: CreateRecordFileInput): Promise<DentalRecord>;
  analyzeRecord(caseId: string, recordId: string, options?: { signal?: AbortSignal }): Promise<Analysis | null>;
  getEvidenceDownloadUrl(caseId: string, recordId: string): Promise<string>;
  getComparison(caseId: string, comparisonId: string): Promise<Comparison>;
  createComparison(
    caseId: string,
    anteMortemRecordId: string,
    postMortemRecordId: string,
  ): Promise<Comparison>;
  addAnnotation(input: {
    comparisonId: string;
    caseId: string;
    fdiCode: string | null;
    text: string;
    authorRef?: string;
  }): Promise<SpecialistAnnotation>;
  deleteAnnotation(annotationId: string): Promise<void>;
  markReportGenerated(comparisonId: string, generatedAt: string): Promise<void>;
  resetDemoData(): Promise<DemoState>;
}

const emptyState = (): DemoState => ({
  cases: [],
  persons: [],
  records: [],
  analyses: [],
  comparisons: [],
  annotations: [],
});

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

// ------------------------------------------------------------------ DEMO
export class DemoDataRepository implements DentalDataRepository {
  readonly mode = "demo" as const;

  constructor(private readonly inner: DemoRepository = new DemoRepository()) {}

  getState(): DemoState {
    return this.inner.getState();
  }

  async load(): Promise<DemoState> {
    return this.inner.getState();
  }

  async getCase(caseId: string): Promise<CaseSummary> {
    const found = this.inner.getState().cases.find((item) => item.caseId === caseId);
    if (!found) throw new Error("No se encontró el expediente DEMO.");
    return found;
  }

  async createCase(input: { caseReference: string; description?: string }) {
    return this.inner.createCase(input);
  }

  async updateCase(
    caseId: string,
    patch: { description?: string; status?: "OPEN" | "CLOSED" },
  ) {
    return this.inner.updateCase(caseId, patch);
  }

  async deleteCase(caseId: string): Promise<void> {
    this.inner.deleteCase(caseId);
  }

  async createPerson(caseId: string, displayReference: string) {
    return this.inner.createPerson(caseId, displayReference);
  }

  async createRecordFromFile(input: CreateRecordFileInput) {
    return this.inner.createRecordFromFile(input);
  }

  async analyzeRecord(): Promise<Analysis | null> {
    throw new Error("El análisis asíncrono del servidor solo está disponible en modo AWS.");
  }

  async getEvidenceDownloadUrl(): Promise<string> {
    throw new Error("La descarga desde S3 solo está disponible en modo AWS.");
  }

  async getComparison(_caseId: string, comparisonId: string): Promise<Comparison> {
    const comparison = this.inner.getState().comparisons.find((item) => item.comparisonId === comparisonId);
    if (!comparison) throw new Error("No se encontró la comparación DEMO.");
    return comparison;
  }

  async createComparison(
    caseId: string,
    anteMortemRecordId: string,
    postMortemRecordId: string,
  ): Promise<Comparison> {
    const state = this.inner.getState();
    // Mirror the server eligibility gates (T-10.2): same case, side types,
    // ANALYZED status and a COMPLETED analysis on both records.
    const amRecord = state.records.find(
      (r) => r.recordId === anteMortemRecordId && r.caseId === caseId,
    );
    const pmRecord = state.records.find(
      (r) => r.recordId === postMortemRecordId && r.caseId === caseId,
    );
    if (!amRecord || !pmRecord) {
      throw new Error("Los registros seleccionados no pertenecen al expediente DEMO indicado.");
    }
    if (amRecord.recordType !== "ANTE_MORTEM" || pmRecord.recordType !== "POST_MORTEM") {
      throw new Error("El par DEMO debe ser un registro AM y un registro PM del expediente.");
    }
    if (amRecord.status !== "ANALYZED" || pmRecord.status !== "ANALYZED") {
      throw new Error(
        "Ambos registros DEMO deben estar ANALYZED (analizados) para compararse.",
      );
    }
    const latestCompleted = (recordId: string) =>
      state.analyses.find((a) => a.recordId === recordId && a.status === "COMPLETED");
    const amAnalysis = latestCompleted(anteMortemRecordId);
    const pmAnalysis = latestCompleted(postMortemRecordId);
    if (!amAnalysis || !pmAnalysis) {
      throw new Error(
        "Ambos registros requieren un análisis COMPLETED DEMO para compararse. " +
          "En esta fase solo los registros semilla de DEMO-CASO-001 tienen análisis simulado.",
      );
    }
    const comparison = compareDemoFindings({
      caseId,
      anteMortemRecordId,
      postMortemRecordId,
      amAnalysisId: amAnalysis.analysisId,
      pmAnalysisId: pmAnalysis.analysisId,
      amFindings: amAnalysis.findings,
      pmFindings: pmAnalysis.findings,
    });
    return this.inner.saveComparison(comparison);
  }

  async addAnnotation(input: {
    comparisonId: string;
    caseId: string;
    fdiCode: string | null;
    text: string;
    authorRef?: string;
  }) {
    return this.inner.addAnnotation(input);
  }

  async deleteAnnotation(annotationId: string): Promise<void> {
    this.inner.deleteAnnotation(annotationId);
  }

  async markReportGenerated(comparisonId: string, generatedAt: string): Promise<void> {
    this.inner.markReportGenerated(comparisonId, generatedAt);
  }

  async resetDemoData(): Promise<DemoState> {
    return this.inner.resetDemoData();
  }
}

// ------------------------------------------------------------------- AWS
interface PresignResponse {
  recordId: string;
  uploadUrl: string;
  s3Key: string;
  expiresInSeconds: number;
  expiresAt: string;
}

interface RecordWithAnalysis extends DentalRecord {
  latestAnalysis?: Analysis | null;
}

interface AnalyzeResponse {
  analysisId: string;
  status: "PROCESSING";
}

const AWS_REPORTS_KEY = "dental-id-ai:aws-reports:v1";

export class ApiDataRepository implements DentalDataRepository {
  readonly mode = "aws" as const;
  private snapshot: DemoState = emptyState();
  private loadSequence = 0;
  private readonly inFlightLoads = new Map<string, {
    promise: Promise<DemoState>;
    controller: AbortController;
    consumers: Set<symbol>;
    settled: boolean;
  }>();
  private readonly detailVersions = new Map<string, number>();
  private activeGetRequests = 0;
  private readonly getWaiters: Array<{
    resolve: (release: () => void) => void;
    reject: (error: unknown) => void;
    signal?: AbortSignal;
    onAbort?: () => void;
  }> = [];
  private readonly maxConcurrentGets: number;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly pendingUploads = new Map<string, {
    presigned: PresignResponse;
    uploaded: boolean;
    sha256: string;
  }>();

  constructor(
    private readonly baseUrl: string,
    private readonly fetchFn: typeof fetch = (...args) => fetch(...args),
    options: { maxConcurrentGets?: number; timeoutMs?: number; maxRetries?: number } = {},
  ) {
    this.maxConcurrentGets = Math.max(1, options.maxConcurrentGets ?? 3);
    this.timeoutMs = Math.max(1, options.timeoutMs ?? 15_000);
    this.maxRetries = Math.max(0, options.maxRetries ?? 2);
  }

  getState(): DemoState {
    return clone(this.snapshot);
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    if (!this.baseUrl) {
      throw new ApiClientError(
        "CONFIGURATION_ERROR",
        "Falta configurar VITE_API_BASE_URL (ver frontend/.env.example).",
        0,
      );
    }
    const isGet = method === "GET";
    for (let attempt = 0; ; attempt += 1) {
      const releaseSlot = isGet ? await this.acquireGetSlot(signal) : undefined;
      const timeout = new AbortController();
      const timer = isGet ? window.setTimeout(() => timeout.abort(), this.timeoutMs) : undefined;
      const combined = new AbortController();
      const abort = () => combined.abort();
      signal?.addEventListener("abort", abort, { once: true });
      if (isGet) timeout.signal.addEventListener("abort", abort, { once: true });
      let response: Response | undefined;
      let parsedError: {
        error?: { code: string; message: string; details?: Array<{ field: string; message: string }> };
      } = {};
      try {
        response = await this.fetchFn(`${this.baseUrl}${path}`, {
          method,
          headers: { "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: combined.signal,
        });
        if (response.ok) return (await response.json()) as T;
        try {
          parsedError = await response.json() as typeof parsedError;
        } catch { /* Non-JSON error body: keep generic message. */ }
      } catch (error) {
        if (signal?.aborted) throw error;
        if (timeout.signal.aborted) {
          throw new ApiClientError("TIMEOUT", "La solicitud a la API agotó el tiempo de espera.", 0);
        }
        if (response?.ok) throw error;
        throw new ApiClientError("NETWORK_ERROR", "No se pudo contactar con la API AWS (red o CORS).", 0);
      } finally {
        if (timer !== undefined) window.clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        releaseSlot?.();
      }
      if (!response) throw new ApiClientError("NETWORK_ERROR", "No se pudo contactar con la API AWS (red o CORS).", 0);
      const retryable = isGet && [429, 502, 503, 504].includes(response.status);
      if (retryable && attempt < this.maxRetries && !signal?.aborted) {
        const retryAfter = response.headers?.get("Retry-After");
        const retryMs = this.retryDelayMs(retryAfter, attempt);
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        await new Promise<void>((resolve, reject) => {
          const onAbort = () => {
            window.clearTimeout(id);
            signal?.removeEventListener("abort", onAbort);
            reject(new DOMException("Aborted", "AbortError"));
          };
          const id = window.setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
          }, retryMs);
          signal?.addEventListener("abort", onAbort, { once: true });
        });
        continue;
      }
      let code = "HTTP_ERROR";
      let message = `La API respondió ${response.status}.`;
      let details: Array<{ field: string; message: string }> | undefined;
      if (parsedError.error) {
        code = parsedError.error.code;
        message = parsedError.error.message;
        details = parsedError.error.details;
      }
      throw new ApiClientError(code, message, response.status, details);
    }
  }

  private acquireGetSlot(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
    if (this.activeGetRequests < this.maxConcurrentGets && this.getWaiters.length === 0) {
      this.activeGetRequests += 1;
      return Promise.resolve(this.createGetRelease());
    }
    return new Promise((resolve, reject) => {
      const waiter: (typeof this.getWaiters)[number] = { resolve, reject, signal };
      waiter.onAbort = () => {
        const index = this.getWaiters.indexOf(waiter);
        if (index >= 0) this.getWaiters.splice(index, 1);
        reject(new DOMException("Aborted", "AbortError"));
      };
      signal?.addEventListener("abort", waiter.onAbort, { once: true });
      this.getWaiters.push(waiter);
    });
  }

  private createGetRelease(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const waiter = this.getWaiters.shift();
      if (waiter) {
        waiter.signal?.removeEventListener("abort", waiter.onAbort!);
        waiter.resolve(this.createGetRelease());
      } else {
        this.activeGetRequests -= 1;
      }
    };
  }

  private readReportMarks(): Record<string, { at: string; version: string }> {
    try {
      const raw = window.localStorage.getItem(AWS_REPORTS_KEY);
      return raw ? (JSON.parse(raw) as Record<string, { at: string; version: string }>) : {};
    } catch {
      return {};
    }
  }

  async load(options: { signal?: AbortSignal; detailsOnly?: boolean } = {}): Promise<DemoState> {
    if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const key = options.detailsOnly ? "details" : "full";
    let shared = this.inFlightLoads.get(key);
    if (!shared || shared.controller.signal.aborted) {
      const sequence = ++this.loadSequence;
      const controller = new AbortController();
      const next = this.loadSnapshot(sequence, { ...options, signal: controller.signal });
      shared = { promise: next, controller, consumers: new Set(), settled: false };
      this.inFlightLoads.set(key, shared);
      const entry = shared;
      void next.then(
        () => { entry.settled = true; },
        () => { entry.settled = true; },
      ).finally(() => {
        if (this.inFlightLoads.get(key) === entry) this.inFlightLoads.delete(key);
      });
    }
    const entry = shared;
    const consumer = Symbol(key);
    entry.consumers.add(consumer);
    return new Promise<DemoState>((resolve, reject) => {
      let complete = false;
      const releaseConsumer = () => {
        if (complete) return;
        complete = true;
        options.signal?.removeEventListener("abort", onAbort);
        entry.consumers.delete(consumer);
        if (!entry.settled && entry.consumers.size === 0) entry.controller.abort();
      };
      const onAbort = () => {
        releaseConsumer();
        reject(new DOMException("Aborted", "AbortError"));
      };
      options.signal?.addEventListener("abort", onAbort, { once: true });
      entry.promise.then(
        (state) => {
          if (complete) return;
          releaseConsumer();
          resolve(clone(state));
        },
        (error: unknown) => {
          if (complete) return;
          releaseConsumer();
          reject(error);
        },
      );
      if (options.signal?.aborted) onAbort();
    });
  }

  private async loadSnapshot(
    sequence: number,
    options: { signal?: AbortSignal; detailsOnly?: boolean },
  ): Promise<DemoState> {
    let cases = this.snapshot.cases;
    let persons = this.snapshot.persons;
    let records = this.snapshot.records;
    let priorComparisons = this.snapshot.comparisons;
    let comparisons: Comparison[] = [];
    if (!options.detailsOnly) {
      cases = (await this.request<{ items: CaseSummary[] }>("GET", "/cases?limit=200", undefined, options.signal)).items;
      const tasks = cases.flatMap((caseFile) => ([
        { caseFile, kind: "persons" as const },
        { caseFile, kind: "records" as const },
        { caseFile, kind: "comparisons" as const },
      ]));
      const results = await this.mapLimit(tasks, this.maxConcurrentGets, async ({ caseFile, kind }) => {
        if (kind === "persons") {
          return { kind, items: (await this.request<{ items: DemoPerson[] }>(
            "GET", `/cases/${caseFile.caseId}/persons`, undefined, options.signal,
          )).items };
        }
        if (kind === "records") {
          return { kind, items: (await this.request<{ items: DentalRecord[] }>(
            "GET", `/cases/${caseFile.caseId}/records`, undefined, options.signal,
          )).items };
        }
        return { kind, items: (await this.request<{ items: Comparison[] }>(
          "GET", `/cases/${caseFile.caseId}/comparisons`, undefined, options.signal,
        )).items };
      });
      persons = results.flatMap((x) => x.kind === "persons" ? x.items : []);
      records = results.flatMap((x) => x.kind === "records" ? x.items : []);
      comparisons = results.flatMap((x) => x.kind === "comparisons" ? x.items : []);
      priorComparisons = comparisons;
    } else {
      comparisons = priorComparisons;
    }
    const analyses: Analysis[] = options.detailsOnly ? [...this.snapshot.analyses] : [];
    const detailErrors: Array<{ recordId: string; message: string }> = [];
    const priorErrors = options.detailsOnly ? (this.snapshot.detailErrors ?? []) : [];
    const recordsToFetch = options.detailsOnly
      ? records.filter((record) => priorErrors.some((error) => error.recordId === record.recordId))
      : records;
    if (options.detailsOnly) {
      analyses.splice(0, analyses.length, ...analyses.filter(
        (analysis) => !recordsToFetch.some((record) => record.recordId === analysis.recordId),
      ));
    }
    const detailResults = await this.mapLimit(recordsToFetch, this.maxConcurrentGets, async (record) => {
      try {
        const detail = await this.request<RecordWithAnalysis>(
          "GET", `/cases/${record.caseId}/records/${record.recordId}`, undefined, options.signal,
        );
        return { analysis: detail.latestAnalysis ?? undefined, error: undefined };
      } catch (error) {
        if (options.signal?.aborted) throw error;
        return {
          analysis: undefined,
          error: {
            recordId: record.recordId,
            message: error instanceof Error ? error.message : "Error al consultar el detalle.",
          },
        };
      }
    });
    detailErrors.push(...detailResults.flatMap((result) => result.error ? [result.error] : []));
    for (let index = 0; index < detailResults.length; index += 1) {
      const { analysis, error } = detailResults[index];
      const recordId = recordsToFetch[index].recordId;
      if (analysis) {
        analyses.push({ ...analysis, possiblyStale: false });
      } else if (error) {
        const previous = this.snapshot.analyses.find((item) => item.recordId === recordId);
        if (previous) analyses.push({ ...previous, possiblyStale: true });
      }
    }
    const remainingErrors = options.detailsOnly
      ? priorErrors.filter((old) => !recordsToFetch.some((record) => record.recordId === old.recordId))
      : [];
    detailErrors.unshift(...remainingErrors);

    const analysisById = new Map(analyses.map((a) => [a.analysisId, a]));
    const marks = this.readReportMarks();
    const enrichedComparisons = comparisons.map((comparison) => {
        const am = comparison.amAnalysisId ? analysisById.get(comparison.amAnalysisId) : undefined;
        const pm = comparison.pmAnalysisId ? analysisById.get(comparison.pmAnalysisId) : undefined;
        const mark = marks[comparison.comparisonId];
        return {
          ...comparison,
          simulated: Boolean(am?.simulated || pm?.simulated),
          reportGeneratedAt:
            mark?.version === PDF_GENERATOR_VERSION ? mark.at : undefined,
          reportGeneratorVersion:
            mark?.version === PDF_GENERATOR_VERSION ? mark.version : undefined,
        };
      });
    const nextSnapshot: DemoState = {
      cases,
      persons,
      records,
      analyses,
      comparisons: enrichedComparisons,
      annotations: [],
      detailErrors,
    };
    if (options.signal?.aborted) return clone(this.snapshot);
    if (options.detailsOnly) {
      const merged = clone(this.snapshot);
      const currentErrors = new Map((merged.detailErrors ?? []).map((item) => [item.recordId, item]));
      for (let index = 0; index < recordsToFetch.length; index += 1) {
        const recordId = recordsToFetch[index].recordId;
        if (!currentErrors.has(recordId) || (this.detailVersions.get(recordId) ?? 0) > sequence) continue;
        const result = detailResults[index];
        merged.analyses = merged.analyses.filter((item) => item.recordId !== recordId);
        currentErrors.delete(recordId);
        if (result.error) {
          const prior = this.snapshot.analyses.find((item) => item.recordId === recordId);
          if (prior) merged.analyses.push({ ...prior, possiblyStale: true });
          currentErrors.set(recordId, result.error);
        } else if (result.analysis) {
          merged.analyses.push({ ...result.analysis, possiblyStale: false });
        }
        this.detailVersions.set(recordId, sequence);
      }
      merged.detailErrors = [...currentErrors.values()];
      this.snapshot = merged;
    } else {
      const newerIds = [...this.detailVersions.entries()]
        .filter(([, version]) => version > sequence)
        .map(([recordId]) => recordId);
      for (const recordId of newerIds) {
        nextSnapshot.analyses = nextSnapshot.analyses.filter((item) => item.recordId !== recordId);
        const currentAnalysis = this.snapshot.analyses.find((item) => item.recordId === recordId);
        if (currentAnalysis) nextSnapshot.analyses.push(currentAnalysis);
        nextSnapshot.detailErrors = (nextSnapshot.detailErrors ?? []).filter((item) => item.recordId !== recordId);
        const currentError = this.snapshot.detailErrors?.find((item) => item.recordId === recordId);
        if (currentError) nextSnapshot.detailErrors.push(currentError);
      }
      for (const record of recordsToFetch) {
        if ((this.detailVersions.get(record.recordId) ?? 0) <= sequence) {
          this.detailVersions.set(record.recordId, sequence);
        }
      }
      this.snapshot = nextSnapshot;
    }
    return this.getState();
  }

  private retryDelayMs(retryAfter: string | null, attempt: number): number {
    if (retryAfter?.trim()) {
      const value = retryAfter.trim();
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
      const date = Date.parse(value);
      if (Number.isFinite(date)) return Math.max(0, date - Date.now());
    }
    return 100 + Math.random() * Math.min(4_000, 250 * 2 ** attempt);
  }

  private async mapLimit<T, R>(
    items: T[],
    limit: number,
    work: (item: T) => Promise<R>,
  ): Promise<R[]> {
    const results = new Array<R>(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index]);
      }
    }));
    return results;
  }

  async createCase(input: { caseReference: string; description?: string }) {
    const created = await this.request<CaseSummary>("POST", "/cases", input);
    return created;
  }

  async getCase(caseId: string): Promise<CaseSummary> {
    return this.request<CaseSummary>("GET", `/cases/${caseId}`);
  }

  async updateCase(
    caseId: string,
    patch: { description?: string; status?: "OPEN" | "CLOSED" },
  ) {
    const body: Record<string, unknown> = {};
    if (patch.description !== undefined) body.description = patch.description;
    if (patch.status !== undefined) body.status = patch.status;
    const updated = await this.request<CaseSummary>("PATCH", `/cases/${caseId}`, body);
    return updated;
  }

  async deleteCase(_caseId: string): Promise<void> {
    throw new Error(
      "El borrado de expedientes no está disponible en la API AWS (preservación de evidencias).",
    );
  }

  async createPerson(caseId: string, displayReference: string) {
    const created = await this.request<DemoPerson>(
      "POST",
      `/cases/${caseId}/persons`,
      { displayReference },
    );
    return created;
  }

  async createRecordFromFile(input: CreateRecordFileInput): Promise<DentalRecord> {
    const contentType = resolveImageContentType(input.file);
    const sha256 = await computeFileSha256(input.file);
    const uploadKey = [input.caseId, input.recordType, input.personId ?? "", input.file.name, input.file.size, sha256].join(":");
    let pending = this.pendingUploads.get(uploadKey);
    if (!pending) {
      const presigned = await this.request<PresignResponse>(
        "POST",
        `/cases/${input.caseId}/records/presign`,
        {
          recordType: input.recordType,
          ...(input.recordType === "ANTE_MORTEM" && input.personId
            ? { personId: input.personId }
            : {}),
          originalFileName: input.file.name,
          contentType,
          sizeBytes: input.file.size,
        },
      );
      pending = { presigned, uploaded: false, sha256 };
      this.pendingUploads.set(uploadKey, pending);
    }

    if (!pending.uploaded) {
      let uploadResponse: Response;
      try {
        uploadResponse = await this.fetchFn(pending.presigned.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": contentType },
          body: input.file,
        });
      } catch {
        throw new ApiClientError(
          "UPLOAD_NETWORK_ERROR",
          "No se pudo completar la subida a S3 (red o CORS). El registro pendiente se conserva; reintente el mismo archivo para evitar crear otro registro.",
          0,
        );
      }
      if (!uploadResponse.ok) {
        throw new ApiClientError(
          "UPLOAD_ERROR",
          uploadResponse.status === 403
            ? "La URL de subida pudo expirar. El registro pendiente se conserva y el backend no ofrece renovación de URL; no vuelva a presignar para evitar duplicados."
            : `La subida directa a S3 falló (HTTP ${uploadResponse.status}). El registro pendiente se conserva.`,
          uploadResponse.status,
        );
      }
      pending.uploaded = true;
    }

    const record = await this.request<DentalRecord>(
      "POST",
      `/cases/${input.caseId}/records/${pending.presigned.recordId}/confirm`,
      { sha256 },
    );
    this.pendingUploads.delete(uploadKey);
    return record;
  }

  async analyzeRecord(
    caseId: string,
    recordId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<Analysis | null> {
    await this.request<AnalyzeResponse>(
      "POST",
      `/cases/${caseId}/records/${recordId}/analyze`,
      {},
      options.signal,
    );
    const delays = [250, 500, 1_000, 2_000, 3_000, 3_000, 3_000];
    for (let index = 0; index <= delays.length; index += 1) {
      if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const detail = await this.request<RecordWithAnalysis>(
        "GET",
        `/cases/${caseId}/records/${recordId}`,
        undefined,
        options.signal,
      );
      this.snapshot = {
        ...this.snapshot,
        records: this.snapshot.records.map((record) =>
          record.recordId === recordId ? detail : record,
        ),
        analyses: [
          ...this.snapshot.analyses.filter((analysis) => analysis.recordId !== recordId),
          ...(detail.latestAnalysis ? [{ ...detail.latestAnalysis, possiblyStale: false }] : []),
        ],
      };
      const analysis = detail.latestAnalysis;
      if (analysis && ["COMPLETED", "FAILED"].includes(analysis.status)) return analysis;
      if (detail.status === "NOT_ASSESSABLE") {
        return analysis ?? null;
      }
      if (index < delays.length) await this.abortableDelay(delays[index], options.signal);
    }
    throw new ApiClientError(
      "ANALYSIS_TIMEOUT",
      "El análisis continúa en segundo plano. Actualice el detalle del registro para consultar su estado.",
      0,
    );
  }

  private abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
      const timer = window.setTimeout(() => {
        signal?.removeEventListener("abort", abort);
        resolve();
      }, ms);
      const abort = () => {
        window.clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      };
      signal?.addEventListener("abort", abort, { once: true });
    });
  }

  async getEvidenceDownloadUrl(caseId: string, recordId: string): Promise<string> {
    const result = await this.request<{ downloadUrl: string }>(
      "GET",
      `/cases/${caseId}/records/${recordId}/download-url`,
    );
    return result.downloadUrl;
  }

  async createComparison(
    caseId: string,
    anteMortemRecordId: string,
    postMortemRecordId: string,
  ): Promise<Comparison> {
    const created = await this.request<Comparison>(
      "POST",
      `/cases/${caseId}/comparisons`,
      { anteMortemRecordId, postMortemRecordId },
    );
    return this.getComparison(caseId, created.comparisonId);
  }

  async getComparison(caseId: string, comparisonId: string): Promise<Comparison> {
    return this.request<Comparison>(
      "GET",
      `/cases/${caseId}/comparisons/${comparisonId}`,
    );
  }

  async addAnnotation(_input: {
    comparisonId: string;
    caseId: string;
    fdiCode: string | null;
    text: string;
    authorRef?: string;
  }): Promise<SpecialistAnnotation> {
    throw new Error(
      "Las anotaciones del revisor solo están disponibles en modo DEMO (sin endpoint en la API AWS).",
    );
  }

  async deleteAnnotation(_annotationId: string): Promise<void> {
    throw new Error(
      "Las anotaciones del revisor solo están disponibles en modo DEMO (sin endpoint en la API AWS).",
    );
  }

  async markReportGenerated(comparisonId: string, generatedAt: string): Promise<void> {
    const marks = this.readReportMarks();
    marks[comparisonId] = { at: generatedAt, version: PDF_GENERATOR_VERSION };
    try {
      window.localStorage.setItem(AWS_REPORTS_KEY, JSON.stringify(marks));
    } catch {
      // localStorage unavailable: mark only lives in the current snapshot.
    }
    this.snapshot = {
      ...this.snapshot,
      comparisons: this.snapshot.comparisons.map((c) =>
        c.comparisonId === comparisonId
          ? { ...c, reportGeneratedAt: generatedAt, reportGeneratorVersion: PDF_GENERATOR_VERSION }
          : c,
      ),
    };
  }

  async resetDemoData(): Promise<DemoState> {
    throw new Error("La restauración de datos DEMO no aplica al modo AWS.");
  }
}

export function createDataRepository(mode: DataMode): DentalDataRepository {
  return mode === "aws"
    ? new ApiDataRepository(getApiBaseUrl())
    : new DemoDataRepository(new DemoRepository());
}

export function getConfiguredMode(): DataMode {
  const configured = import.meta.env.VITE_APP_MODE;
  return configured === "api" ? "aws" : "demo";
}
