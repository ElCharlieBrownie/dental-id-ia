import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  NotebookPen,
  Play,
  Trash2,
  X,
} from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { OdontogramLegend, OdontogramPanel } from "../components/OdontogramChart";
import type { ConfirmRequest } from "../components/ConfirmDialog";
import { ModeBadge, StatusBadge } from "../components/StatusBadge";
import type { DataMode, DentalDataRepository } from "../services/dataRepository";
import { formatFdiLabel } from "../services/fdiCatalog";
import { PDF_GENERATOR_VERSION, generateComparisonReportPdf } from "../services/reportPdf";
import type { DemoState } from "../services/demoRepository";
import type { ToastKind } from "../components/Toasts";
import type { Comparison, ComparisonStatus, DentalRecord, RecordType } from "../types";

interface ComparisonViewProps {
  state: DemoState;
  mode: DataMode;
  repository: DentalDataRepository;
  refresh: () => Promise<void>;
  notify: (kind: ToastKind, message: string) => void;
  onNavigateCases: () => void;
  onRequestConfirm: (request: ConfirmRequest) => void;
}

const CHARACTERISTIC_LABELS: Record<string, string> = {
  presence: "Presencia",
  restorationVisible: "Restauración visible",
  crownVisible: "Corona visible",
  endodonticTreatmentVisible: "Endodoncia visible",
};

function formatValue(value: boolean | string | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Visible" : "No visible";
  if (value === "PRESENT") return "Presente";
  if (value === "ABSENT") return "Ausente";
  if (value === "UNKNOWN") return "Desconocida";
  return value;
}

function latestCompletedAnalysis(state: DemoState, recordId: string) {
  return state.analyses.find(
    (a) => a.recordId === recordId && a.status === "COMPLETED",
  );
}

/**
 * Eligibility for comparison (T-10.2): same case, expected side type,
 * record ANALYZED and a COMPLETED analysis available. The backend
 * re-validates every condition; this only drives the selectors.
 */
function isEligibleRecord(
  state: DemoState,
  record: DentalRecord,
  caseId: string,
  recordType: RecordType,
): boolean {
  return (
    !(state.detailErrors ?? []).some((error) => error.recordId === record.recordId) &&
    record.caseId === caseId &&
    record.recordType === recordType &&
    record.status === "ANALYZED" &&
    latestCompletedAnalysis(state, record.recordId) != null
  );
}

/**
 * Functional DEMO comparison + specialist review (T-07/T-08/T-09):
 * an explicitly selected AM/PM pair from the same case, compared
 * locally with the deterministic mirror engine, reviewable by tooth
 * with separate specialist annotations, and downloadable as a local
 * DEMO PDF report. No AI, no candidate search, no identity conclusion.
 */
export function ComparisonView({
  state,
  mode,
  repository,
  refresh,
  notify,
  onNavigateCases,
  onRequestConfirm,
}: ComparisonViewProps) {
  const [caseId, setCaseId] = useState<string>(state.cases[0]?.caseId ?? "");
  const [amRecordId, setAmRecordId] = useState("");
  const [pmRecordId, setPmRecordId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<Comparison | null>(null);
  const [expandedFdi, setExpandedFdi] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"ALL" | ComparisonStatus>("ALL");
  const [fdiSearch, setFdiSearch] = useState("");
  const [generalNoteText, setGeneralNoteText] = useState("");
  const [toothNoteText, setToothNoteText] = useState("");
  const [authorRef, setAuthorRef] = useState("OPERADOR-DEMO");
  const [annotationError, setAnnotationError] = useState<string | null>(null);

  useEffect(() => {
    setAmRecordId("");
    setPmRecordId("");
    setResult(null);
    setFormError(null);
    setExpandedFdi(null);
    setStatusFilter("ALL");
    setFdiSearch("");
    setGeneralNoteText("");
    setToothNoteText("");
    setAnnotationError(null);
  }, [caseId]);

  useEffect(() => {
    setToothNoteText("");
    setAnnotationError(null);
  }, [expandedFdi]);

  const amRecords = useMemo(
    () => state.records.filter((r) => isEligibleRecord(state, r, caseId, "ANTE_MORTEM")),
    [state, caseId],
  );
  const pmRecords = useMemo(
    () => state.records.filter((r) => isEligibleRecord(state, r, caseId, "POST_MORTEM")),
    [state, caseId],
  );

  // If the case list arrives after first render, default to the first case.
  useEffect(() => {
    if (!caseId && state.cases.length > 0) {
      setCaseId(state.cases[0].caseId);
    }
  }, [caseId, state.cases]);

  // A selection stops being valid whenever its record leaves the eligible
  // set (status change after a refresh, analysis superseded, case switch).
  useEffect(() => {
    if (amRecordId && !amRecords.some((r) => r.recordId === amRecordId)) {
      setAmRecordId("");
    }
    if (pmRecordId && !pmRecords.some((r) => r.recordId === pmRecordId)) {
      setPmRecordId("");
    }
  }, [amRecords, pmRecords, amRecordId, pmRecordId]);
  const caseComparisons = useMemo(
    () => state.comparisons.filter((c) => c.caseId === caseId),
    [state.comparisons, caseId],
  );

  // Source findings for the odontograms: only the selected records' own
  // completed analyses drive each panel (never the T-07 result).
  const amFindings = amRecordId
    ? (latestCompletedAnalysis(state, amRecordId)?.findings ?? null)
    : null;
  const pmFindings = pmRecordId
    ? (latestCompletedAnalysis(state, pmRecordId)?.findings ?? null)
    : null;
  const selectedToothResult = result?.toothResults.find(
    (t) => t.fdiCode === expandedFdi,
  );

  const filteredTeeth = useMemo(() => {
    if (!result) return [];
    const term = fdiSearch.trim().toLowerCase();
    return result.toothResults.filter((tooth) => {
      const matchesStatus = statusFilter === "ALL" || tooth.status === statusFilter;
      const label = formatFdiLabel(tooth.fdiCode).toLowerCase();
      const matchesSearch = !term || label.includes(term) || tooth.fdiCode.includes(term);
      return matchesStatus && matchesSearch;
    });
  }, [result, statusFilter, fdiSearch]);

  const expandedIndex = filteredTeeth.findIndex((t) => t.fdiCode === expandedFdi);

  function annotationsFor(comparisonId: string, fdiCode: string | null) {
    return state.annotations.filter(
      (a) => a.comparisonId === comparisonId && a.fdiCode === fdiCode,
    );
  }

  const [running, setRunning] = useState(false);
  const [savingAnnotation, setSavingAnnotation] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function handleRun(event: React.FormEvent) {
    event.preventDefault();
    if (running) return;
    setFormError(null);

    if (!caseId) {
      setFormError(mode === "demo" ? "Seleccione un expediente DEMO." : "Seleccione un expediente.");
      return;
    }
    if (!amRecordId || !pmRecordId) {
      setFormError("Seleccione explícitamente un registro AM y un registro PM del expediente.");
      return;
    }
    if (!amRecords.some((r) => r.recordId === amRecordId)) {
      setFormError(
        "El registro AM seleccionado ya no es elegible: requiere estado ANALYZED y análisis válido.",
      );
      return;
    }
    if (!pmRecords.some((r) => r.recordId === pmRecordId)) {
      setFormError(
        "El registro PM seleccionado ya no es elegible: requiere estado ANALYZED y análisis válido.",
      );
      return;
    }
    if (amRecordId === pmRecordId) {
      setFormError("Los registros AM y PM deben ser distintos.");
      return;
    }

    setRunning(true);
    try {
      // DEMO: local mirror engine. AWS: server-side deterministic engine.
      const comparison = await repository.createComparison(caseId, amRecordId, pmRecordId);
      if (!mounted.current) return;
      await refresh();
      if (!mounted.current) return;
      setResult(comparison);
      setExpandedFdi(null);
      notify("success", "Comparación ejecutada (determinista, sin IA).");
    } catch (error) {
      if (!mounted.current) return;
      const message =
        error instanceof Error
          ? error.message
          : "No se pudo ejecutar la comparación.";
      setFormError(message);
      notify("error", message);
    } finally {
      if (mounted.current) setRunning(false);
    }
  }

  function handleSelectTooth(fdiCode: string) {
    // Sync with the table: clear filters so the chosen tooth is visible.
    setStatusFilter("ALL");
    setFdiSearch("");
    setExpandedFdi(fdiCode);
  }

  async function handleDownloadPdf(comparison: Comparison) {
    const caseFile = state.cases.find((c) => c.caseId === comparison.caseId);
    const amRecord = state.records.find((r) => r.recordId === comparison.anteMortemRecordId);
    const pmRecord = state.records.find((r) => r.recordId === comparison.postMortemRecordId);
    const blob = generateComparisonReportPdf({
      comparison,
      caseReference: caseFile?.caseReference ?? comparison.caseId ?? "-",
      amRecord,
      pmRecord,
      amAnalysis: amRecord ? latestCompletedAnalysis(state, amRecord.recordId) : undefined,
      pmAnalysis: pmRecord ? latestCompletedAnalysis(state, pmRecord.recordId) : undefined,
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `dental-id-ai-informe-${comparison.comparisonId}.pdf`;
    anchor.click();
    URL.revokeObjectURL(url);
    const generatedAt = new Date().toISOString();
    await repository.markReportGenerated(comparison.comparisonId, generatedAt);
    await refresh();
    if (result?.comparisonId === comparison.comparisonId) {
      setResult({
        ...comparison,
        reportGeneratedAt: generatedAt,
        reportGeneratorVersion: PDF_GENERATOR_VERSION,
      });
    }
    notify(
      "success",
      mode === "demo"
        ? "Informe PDF DEMO descargado."
        : "PDF local SIMULADO descargado; no es un informe pericial validado ni se guarda en el backend.",
    );
  }

  async function handleLoadComparison(comparison: Comparison) {
    if (mode === "demo") {
      setResult(comparison);
      setExpandedFdi(null);
      return;
    }
    try {
      const persisted = await repository.getComparison(comparison.caseId ?? caseId, comparison.comparisonId);
      setResult(persisted);
      setExpandedFdi(null);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "No se pudo consultar la comparación.");
    }
  }

  async function handleAddAnnotation(fdiCode: string | null) {
    if (!result || savingAnnotation) return;
    setAnnotationError(null);
    const text = fdiCode === null ? generalNoteText : toothNoteText;
    setSavingAnnotation(true);
    try {
      await repository.addAnnotation({
        comparisonId: result.comparisonId,
        caseId,
        fdiCode,
        text,
        authorRef,
      });
      await refresh();
      if (fdiCode === null) setGeneralNoteText("");
      else setToothNoteText("");
      notify("success", "Anotación del revisor guardada (no modifica el resultado automático).");
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo guardar la anotación.";
      setAnnotationError(message);
      notify("error", message);
    } finally {
      setSavingAnnotation(false);
    }
  }

  function handleDeleteAnnotation(annotationId: string, preview: string) {
    onRequestConfirm({
      title: "Eliminar anotación DEMO",
      message: `Se eliminará esta anotación del revisor: «${preview}». No afecta al resultado automático de la comparación.`,
      confirmLabel: "Eliminar anotación",
      onConfirm: () => {
        void (async () => {
          try {
            await repository.deleteAnnotation(annotationId);
            await refresh();
            notify("success", "Anotación DEMO eliminada.");
        } catch (error) {
          notify(
            "error",
            error instanceof Error ? error.message : "No se pudo eliminar la anotación.",
          );
          }
        })();
      },
    });
  }

  function renderAnnotations(comparison: Comparison, fdiCode: string | null) {
    const items = annotationsFor(comparison.comparisonId, fdiCode);
    if (items.length === 0) return null;
    return (
      <ul style={{ margin: "10px 0", paddingLeft: 18 }}>
        {items.map((annotation) => (
          <li key={annotation.annotationId}>
            <span>
              <strong>{annotation.authorRef}:</strong> {annotation.text}{" "}
              <span className="muted">({new Date(annotation.createdAt).toLocaleString("es")})</span>
            </span>{" "}
            <button
              type="button"
              className="btn btn-secondary btn-small"
              aria-label={`Eliminar anotación: ${annotation.text}`}
              onClick={() => handleDeleteAnnotation(annotation.annotationId, annotation.text)}
            >
              <Trash2 aria-hidden="true" size={13} />
            </button>
          </li>
        ))}
      </ul>
    );
  }

  if (state.cases.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title={mode === "demo" ? "Sin expedientes DEMO para comparar" : "Sin expedientes en AWS para comparar"}
        description={
          mode === "demo"
            ? "Cree primero un expediente DEMO y asócile registros. La comparación requiere un par AM/PM del mismo expediente con análisis válido."
            : "Cree primero un expediente en AWS y asócile registros. La comparación requiere un par AM/PM del mismo expediente con análisis válido."
        }
      >
        <button type="button" className="btn btn-primary" onClick={onNavigateCases}>
          Ir a Casos
        </button>
      </EmptyState>
    );
  }

  return (
    <>
      <section className="card" aria-labelledby="compare-form-title">
        <div className="section-heading">
          <h3 id="compare-form-title">Comparar par AM/PM seleccionado</h3>
          <ModeBadge mode={mode} />
        </div>
        <p className="muted">
          {mode === "aws"
            ? "Motor determinista en el servidor (AWS): sin IA, sin búsqueda de candidatos y sin "
            : "Motor determinista local: sin IA, sin búsqueda de candidatos y sin "}
          conclusiones de identidad. El especialista elige ambos registros del mismo expediente.
        </p>

        <form
          aria-label={mode === "demo" ? "Comparar registros DEMO" : "Comparar registros"}
          onSubmit={handleRun}
          noValidate
        >
          <div className="form-grid">
            <div className="field">
              <label htmlFor="compare-case">
                Expediente ({mode === "demo" ? "DEMO" : "AWS"})
              </label>
              <select
                id="compare-case"
                className="select-input"
                value={caseId}
                onChange={(e) => setCaseId(e.target.value)}
              >
                {state.cases.map((c) => (
                  <option key={c.caseId} value={c.caseId}>
                    {c.caseReference}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="compare-am">
                Registro ante mortem ({mode === "demo" ? "DEMO" : "AWS"})
              </label>
              <select
                id="compare-am"
                className="select-input"
                value={amRecordId}
                onChange={(e) => setAmRecordId(e.target.value)}
              >
                <option value="">Seleccionar registro AM…</option>
                {amRecords.map((r) => (
                  <option key={r.recordId} value={r.recordId}>
                    {r.originalFileName} ({r.recordId})
                  </option>
                ))}
              </select>
              {amRecords.length === 0 ? (
                <span className="field-hint">
                  No hay evidencias analizadas disponibles para este expediente.
                </span>
              ) : null}
            </div>
            <div className="field">
              <label htmlFor="compare-pm">
                Registro post mortem ({mode === "demo" ? "DEMO" : "AWS"})
              </label>
              <select
                id="compare-pm"
                className="select-input"
                value={pmRecordId}
                onChange={(e) => setPmRecordId(e.target.value)}
              >
                <option value="">Seleccionar registro PM…</option>
                {pmRecords.map((r) => (
                  <option key={r.recordId} value={r.recordId}>
                    {r.originalFileName} ({r.recordId})
                  </option>
                ))}
              </select>
              {pmRecords.length === 0 ? (
                <span className="field-hint">
                  No hay evidencias analizadas disponibles para este expediente.
                </span>
              ) : null}
            </div>
          </div>

          {formError ? (
            <p className="form-error-summary" role="alert">
              {formError}
              <button
                type="button"
                className="form-error-dismiss"
                aria-label="Cerrar mensaje de error"
                onClick={() => setFormError(null)}
              >
                <X aria-hidden="true" size={14} />
              </button>
            </p>
          ) : null}

          <div className="form-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={running || !amRecordId || !pmRecordId}
              aria-busy={running}
            >
              <Play aria-hidden="true" size={16} />{" "}
              {mode === "aws" ? "Ejecutar comparación AWS" : "Ejecutar comparación DEMO"}
            </button>
          </div>
        </form>
      </section>

      <section aria-labelledby="odontograms-title">
        <div className="section-heading">
          <h2 id="odontograms-title" style={{ margin: 0 }}>
            Odontogramas AM/PM
          </h2>
          <ModeBadge mode={mode} />
        </div>
        <p className="muted">
          Cada odontograma muestra solo los hallazgos registrados en su propia fuente
          (sin inferencias). El resultado determinista T-07 se muestra en la tabla y en el
          detalle de la pieza seleccionada.
        </p>
        <OdontogramLegend />
        <div className="odontogram-grid">
          <OdontogramPanel
            title="Ante mortem (AM)"
            subtitle={amRecordId || undefined}
            findings={amFindings}
            selectedFdi={expandedFdi}
            dimmedFdiCodes={
              result
                ? new Set(
                    result.toothResults
                      .filter((t) => !filteredTeeth.some((f) => f.fdiCode === t.fdiCode))
                      .map((t) => t.fdiCode),
                  )
                : undefined
            }
            onSelect={amFindings || pmFindings ? handleSelectTooth : undefined}
          />
          <OdontogramPanel
            title="Post mortem (PM)"
            subtitle={pmRecordId || undefined}
            findings={pmFindings}
            selectedFdi={expandedFdi}
            dimmedFdiCodes={
              result
                ? new Set(
                    result.toothResults
                      .filter((t) => !filteredTeeth.some((f) => f.fdiCode === t.fdiCode))
                      .map((t) => t.fdiCode),
                  )
                : undefined
            }
            onSelect={amFindings || pmFindings ? handleSelectTooth : undefined}
          />
        </div>
        {expandedFdi && (amFindings || pmFindings) ? (
          <section className="card" aria-labelledby="tooth-detail-title" style={{ marginTop: 16 }}>
            <div className="section-heading">
              <h3 id="tooth-detail-title">
                Detalle de la pieza {formatFdiLabel(expandedFdi)}
              </h3>
              {selectedToothResult ? (
                <StatusBadge status={selectedToothResult.status} />
              ) : (
                <span className="badge badge-neutral">Sin resultado T-07 todavía</span>
              )}
            </div>
            <div className="view-grid">
              {[
                { label: "Ante mortem (AM)", list: amFindings },
                { label: "Post mortem (PM)", list: pmFindings },
              ].map((side) => {
                const found = side.list?.find((f) => f.fdiCode === expandedFdi);
                return (
                  <div key={side.label}>
                    <h4>{side.label}</h4>
                    {found ? (
                      <dl className="detail-grid">
                        <div>
                          <dt>Presencia</dt>
                          <dd>{formatValue(found.presence)}</dd>
                        </div>
                        <div>
                          <dt>Restauración</dt>
                          <dd>{formatValue(found.restorationVisible)}</dd>
                        </div>
                        <div>
                          <dt>Corona</dt>
                          <dd>{formatValue(found.crownVisible)}</dd>
                        </div>
                        <div>
                          <dt>Endodoncia</dt>
                          <dd>{formatValue(found.endodonticTreatmentVisible)}</dd>
                        </div>
                        <div>
                          <dt>Confianza / nota</dt>
                          <dd>
                            {found.confidence} · {found.note}
                          </dd>
                        </div>
                      </dl>
                    ) : (
                      <p className="muted">
                        Sin información registrada para esta pieza en este análisis.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            {selectedToothResult ? (
              <>
                <h4>Justificación del resultado T-07</h4>
                <ul>
                  {selectedToothResult.characteristics.map((item) => (
                    <li key={item.characteristic}>
                      <strong>{CHARACTERISTIC_LABELS[item.characteristic] ?? item.characteristic}</strong>{" "}
                      <StatusBadge status={item.status} /> {item.justification}
                    </li>
                  ))}
                </ul>
                {result ? renderAnnotations(result, expandedFdi) : null}
              </>
            ) : (
              <p className="muted">
                Sin resultado de comparación todavía: ejecute la comparación para obtener la
                clasificación determinista de esta pieza.
              </p>
            )}
          </section>
        ) : null}
      </section>

      {caseComparisons.length > 0 ? (
        <section className="card" aria-labelledby="past-comparisons-title">
          <div className="section-heading">
            <h3 id="past-comparisons-title">Historial de comparaciones e informes</h3>
            <ModeBadge mode={mode} />
          </div>
          <p className="muted">
            Las comparaciones mostradas proceden del backend. Los PDF son generados localmente
            por el navegador, no se almacenan en el backend y no constituyen informes periciales validados.
          </p>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Comparación</th>
                  <th scope="col">Par AM/PM</th>
                  <th scope="col">Discrepantes</th>
                  <th scope="col">Informe PDF</th>
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {caseComparisons.map((comparison) => (
                  <tr key={comparison.comparisonId}>
                    <td>{comparison.comparisonId}</td>
                    <td>
                      {comparison.anteMortemRecordId} ↔ {comparison.postMortemRecordId}
                    </td>
                    <td>{comparison.counts.discrepant}</td>
                    <td>
                      {comparison.reportGeneratedAt
                        ? new Date(comparison.reportGeneratedAt).toLocaleString("es")
                        : "—"}
                    </td>
                    <td>
                      <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-small"
                           onClick={() => void handleLoadComparison(comparison)}
                        >
                          Ver resultado
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-small"
                          aria-label={`Descargar informe PDF de ${comparison.comparisonId}`}
                          onClick={() => handleDownloadPdf(comparison)}
                        >
                          <Download aria-hidden="true" size={14} /> PDF
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {result ? (
        <section aria-labelledby="comparison-result-title">
          <div className="section-heading">
            <h2 id="comparison-result-title">Resultado de la comparación</h2>
            <ModeBadge mode={mode} />
            <button
              type="button"
              className="btn btn-primary btn-small"
              style={{ marginLeft: "auto" }}
              onClick={() => handleDownloadPdf(result)}
            >
              <Download aria-hidden="true" size={15} />{" "}
              {mode === "demo" ? "Descargar informe PDF (DEMO)" : "Descargar PDF local (SIMULADO)"}
            </button>
          </div>

          <div className="card">
            <p>{result.summary}</p>
            <dl className="detail-grid">
              <div>
                <dt>Motor</dt>
                <dd>Versión {result.engineVersion} (determinista)</dd>
              </div>
              <div>
                <dt>Concordantes / discrepantes (piezas)</dt>
                <dd>
                  {result.counts.concordant} / {result.counts.discrepant}
                </dd>
              </div>
              <div>
                <dt>Indeterminadas / no evaluables (piezas)</dt>
                <dd>
                  {result.counts.indeterminate} / {result.counts.notAssessable}
                </dd>
              </div>
              <div>
                <dt>Por característica</dt>
                <dd>
                  {result.characteristicCounts?.concordant ?? 0}C ·{" "}
                  {result.characteristicCounts?.discordant ?? 0}D ·{" "}
                  {result.characteristicCounts?.indeterminate ?? 0}I ·{" "}
                  {result.characteristicCounts?.notComparable ?? 0}NC
                </dd>
              </div>
            </dl>
            <p className="pending-note">{result.warning}</p>
            <h4>Limitaciones</h4>
            <ul>
              {(result.limitations ?? []).map((limitation) => (
                <li key={limitation}>{limitation}</li>
              ))}
            </ul>

            <h4>
              <NotebookPen aria-hidden="true" size={15} /> Anotaciones generales del revisor
            </h4>
            <p className="muted">
              Notas del especialista DEMO: se guardan aparte y nunca modifican el resultado
              automático.
            </p>
            {renderAnnotations(result, null)}
            {mode === "demo" ? (
              <>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="general-annotation">Anotación general</label>
                <textarea
                  id="general-annotation"
                  className="textarea-input"
                  rows={2}
                  value={generalNoteText}
                  onChange={(e) => setGeneralNoteText(e.target.value)}
                  placeholder="Observación del revisor sobre la comparación…"
                />
              </div>
              <div className="field">
                <label htmlFor="annotation-author-general">Autor (referencia)</label>
                <input
                  id="annotation-author-general"
                  className="input"
                  type="text"
                  value={authorRef}
                  onChange={(e) => setAuthorRef(e.target.value)}
                />
              </div>
            </div>
            {annotationError ? (
              <p className="field-error" role="alert">
                {annotationError}
              </p>
            ) : null}
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={savingAnnotation}
                aria-busy={savingAnnotation}
                onClick={() => handleAddAnnotation(null)}
              >
                Guardar anotación general
              </button>
            </div>
              </>
            ) : (
              <p className="muted">
                Las anotaciones del revisor solo están disponibles en modo DEMO (la API AWS no
                expone un endpoint de anotaciones).
              </p>
            )}
          </div>

          <div className="toolbar" style={{ marginTop: 16 }}>
            <div className="field">
              <label htmlFor="tooth-search">Buscar pieza FDI o nombre anatómico</label>
              <input
                id="tooth-search"
                className="input"
                type="search"
                value={fdiSearch}
                onChange={(e) => setFdiSearch(e.target.value)}
                placeholder="p. ej., 16 o molar…"
              />
            </div>
            <div className="field">
              <label htmlFor="tooth-status-filter">Filtrar por resultado</label>
              <select
                id="tooth-status-filter"
                className="select-input"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "ALL" | ComparisonStatus)}
              >
                <option value="ALL">Todas</option>
                <option value="CONCORDANT">Concordantes</option>
                <option value="DISCREPANT">Discrepantes</option>
                <option value="INDETERMINATE">Indeterminadas</option>
                <option value="NOT_ASSESSABLE">No evaluables</option>
              </select>
            </div>
          </div>

          {result.toothResults.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="Sin características comparables"
              description="Ninguno de los dos análisis registra piezas FDI: no hay nada que comparar. Esto no equivale a una identificación ni a una exclusión."
            />
          ) : filteredTeeth.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="Sin piezas para este filtro"
              description="Ninguna pieza coincide con la búsqueda o el filtro de resultado aplicados."
            >
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setFdiSearch("");
                  setStatusFilter("ALL");
                }}
              >
                Limpiar filtros
              </button>
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Pieza FDI</th>
                    <th scope="col">Resultado por pieza</th>
                    <th scope="col">Características discordantes</th>
                    <th scope="col">Detalle</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTeeth.map((tooth) => {
                    const expanded = expandedFdi === tooth.fdiCode;
                    return [
                      <tr key={tooth.fdiCode}>
                        <td>
                          <strong>{formatFdiLabel(tooth.fdiCode)}</strong>
                        </td>
                        <td>
                          <StatusBadge status={tooth.status} />
                        </td>
                        <td>
                          {tooth.discrepantCharacteristics.length > 0
                            ? tooth.discrepantCharacteristics
                                .map((name) => CHARACTERISTIC_LABELS[name] ?? name)
                                .join(", ")
                            : "—"}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-secondary btn-small"
                            aria-expanded={expanded}
                            aria-label={`Ver detalle del diente ${tooth.fdiCode}`}
                            onClick={() => setExpandedFdi(expanded ? null : tooth.fdiCode)}
                          >
                            {expanded ? (
                              <ChevronDown aria-hidden="true" size={15} />
                            ) : (
                              <ChevronRight aria-hidden="true" size={15} />
                            )}
                            {expanded ? "Ocultar" : "Justificación"}
                          </button>
                        </td>
                      </tr>,
                      expanded ? (
                        <tr key={`${tooth.fdiCode}-detail`}>
                          <td colSpan={4}>
                            <p style={{ marginTop: 0 }}>
                              <strong>{formatFdiLabel(tooth.fdiCode)}</strong>
                            </p>
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th scope="col">Característica</th>
                                  <th scope="col">AM</th>
                                  <th scope="col">PM</th>
                                  <th scope="col">Resultado</th>
                                  <th scope="col">Justificación</th>
                                </tr>
                              </thead>
                              <tbody>
                                {tooth.characteristics.map((item) => (
                                  <tr key={item.characteristic}>
                                    <td>{CHARACTERISTIC_LABELS[item.characteristic] ?? item.characteristic}</td>
                                    <td>{formatValue(item.amValue)}</td>
                                    <td>{formatValue(item.pmValue)}</td>
                                    <td>
                                      <StatusBadge status={item.status} />
                                    </td>
                                    <td>{item.justification}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>

                            <h4>Anotaciones del revisor para esta pieza</h4>
                            {renderAnnotations(result, tooth.fdiCode)}
                            {mode === "demo" ? (
                            <div className="form-grid">
                              <div className="field">
                                <label htmlFor={`annotation-${tooth.fdiCode}`}>
                                  Anotación para la pieza {tooth.fdiCode}
                                </label>
                                <textarea
                                  id={`annotation-${tooth.fdiCode}`}
                                  className="textarea-input"
                                  rows={2}
                                  value={toothNoteText}
                                  onChange={(e) => setToothNoteText(e.target.value)}
                                  placeholder="Observación separada del resultado automático…"
                                />
                              </div>
                            </div>
                            ) : (
                              <p className="muted">
                                Las anotaciones del revisor solo están disponibles en modo DEMO.
                              </p>
                            )}
                            <div className="form-actions" style={{ justifyContent: "space-between" }}>
                              <span style={{ display: "flex", gap: 8 }}>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-small"
                                  aria-label="Pieza anterior"
                                  disabled={expandedIndex <= 0}
                                  onClick={() =>
                                    expandedIndex > 0 &&
                                    setExpandedFdi(filteredTeeth[expandedIndex - 1].fdiCode)
                                  }
                                >
                                  <ChevronLeft aria-hidden="true" size={15} /> Anterior
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-small"
                                  aria-label="Pieza siguiente"
                                  disabled={expandedIndex < 0 || expandedIndex >= filteredTeeth.length - 1}
                                  onClick={() =>
                                    expandedIndex >= 0 &&
                                    expandedIndex < filteredTeeth.length - 1 &&
                                    setExpandedFdi(filteredTeeth[expandedIndex + 1].fdiCode)
                                  }
                                >
                                  Siguiente <ChevronRight aria-hidden="true" size={15} />
                                </button>
                              </span>
                              {mode === "demo" ? (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-small"
                                  disabled={savingAnnotation}
                                  aria-busy={savingAnnotation}
                                  onClick={() => handleAddAnnotation(tooth.fdiCode)}
                                >
                                  <NotebookPen aria-hidden="true" size={14} /> Guardar anotación
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ) : null,
                    ];
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <EmptyState
          icon={FileText}
          title="Sin comparación ejecutada todavía"
          description="Seleccione un expediente y un par AM/PM del mismo expediente para ver el resultado por pieza y por característica, con su justificación."
        />
      )}
    </>
  );
}
