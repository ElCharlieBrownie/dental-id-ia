import { useEffect, useMemo, useRef, useState } from "react";
import { ImagePlus, Plus, X } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { AnalysisOriginBadge, ModeBadge, StatusBadge } from "../components/StatusBadge";
import { MAX_DEMO_IMAGE_BYTES, type DemoState } from "../services/demoRepository";
import type { DataMode, DentalDataRepository } from "../services/dataRepository";
import type { ToastKind } from "../components/Toasts";
import type { RecordStatus, RecordType } from "../types";

interface RecordsViewProps {
  state: DemoState;
  mode: DataMode;
  repository: DentalDataRepository;
  refresh: () => Promise<void>;
  notify: (kind: ToastKind, message: string) => void;
  onNavigateCases: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function RecordsView({
  state,
  mode,
  repository,
  refresh,
  notify,
  onNavigateCases,
}: RecordsViewProps) {
  const demoSuffix = mode === "demo" ? " DEMO" : "";
  const [search, setSearch] = useState("");
  const [caseFilter, setCaseFilter] = useState<string>("ALL");
  const [typeFilter, setTypeFilter] = useState<"ALL" | RecordType>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | RecordStatus>("ALL");

  const [caseId, setCaseId] = useState<string>(state.cases[0]?.caseId ?? "");
  const [recordType, setRecordType] = useState<RecordType>("ANTE_MORTEM");
  const [personId, setPersonId] = useState<string>("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [uploadStage, setUploadStage] = useState<"idle" | "hashing" | "registering" | "done">("idle");
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const analysisController = useRef<AbortController | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      analysisController.current?.abort();
    };
  }, []);

  async function handleAnalyze() {
    if (!selectedRecord || analysisBusy) return;
    const controller = new AbortController();
    analysisController.current = controller;
    setAnalysisBusy(true);
    try {
      await repository.analyzeRecord(selectedRecord.caseId, selectedRecord.recordId, {
        signal: controller.signal,
      });
      await refresh();
      notify("success", "Análisis finalizado; revise su estado y la etiqueta SIMULADO del proveedor.");
    } catch (error) {
      if ((error as { name?: string }).name !== "AbortError") {
        notify("error", error instanceof Error ? error.message : "No se pudo consultar el análisis.");
      }
    } finally {
      if (analysisController.current === controller) analysisController.current = null;
      if (mounted.current) setAnalysisBusy(false);
    }
  }

  async function handleDownload() {
    if (!selectedRecord) return;
    try {
      const url = await repository.getEvidenceDownloadUrl(selectedRecord.caseId, selectedRecord.recordId);
      const link = document.createElement("a");
      link.href = url;
      link.rel = "noreferrer";
      link.target = "_blank";
      link.click();
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "No se pudo obtener la descarga.");
    }
  }

  const personsForFormCase = useMemo(
    () => state.persons.filter((p) => p.caseId === caseId),
    [state.persons, caseId],
  );

  const filteredRecords = useMemo(() => {
    const term = search.trim().toLowerCase();
    return state.records.filter((record) => {
      const matchesSearch =
        !term ||
        record.originalFileName.toLowerCase().includes(term) ||
        record.recordId.toLowerCase().includes(term);
      const matchesCase = caseFilter === "ALL" || record.caseId === caseFilter;
      const matchesType = typeFilter === "ALL" || record.recordType === typeFilter;
      const matchesStatus = statusFilter === "ALL" || record.status === statusFilter;
      return matchesSearch && matchesCase && matchesType && matchesStatus;
    });
  }, [state.records, search, caseFilter, typeFilter, statusFilter]);

  const selectedRecord =
    state.records.find((r) => r.recordId === selectedRecordId) ?? filteredRecords[0] ?? null;
  const selectedDetailError = selectedRecord
    ? state.detailErrors?.find((error) => error.recordId === selectedRecord.recordId)
    : undefined;
  const selectedAnalysis = selectedRecord
    ? state.analyses.find((analysis) => analysis.recordId === selectedRecord.recordId)
    : undefined;

  function handleTypeChange(nextType: RecordType) {
    setFormError(null);
    setRecordType(nextType);
    if (nextType === "POST_MORTEM") setPersonId("");
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    setFileError(null);
    setUploadStage("idle");
    setProgress(0);
    if (!file) return;
    const lower = file.name.toLowerCase();
    const isPng = lower.endsWith(".png");
    const isJpeg = lower.endsWith(".jpg") || lower.endsWith(".jpeg");
    if (!isPng && !isJpeg) {
      setFileError("Formato no admitido: utilice una imagen JPEG o PNG.");
      return;
    }
    if (file.type && file.type !== (isPng ? "image/png" : "image/jpeg")) {
      setFileError("El tipo del archivo no coincide con su extensión (JPEG/PNG).");
      return;
    }
    if (file.size < 1) {
      setFileError("El archivo está vacío.");
      return;
    }
    if (file.size > MAX_DEMO_IMAGE_BYTES) {
      setFileError(`El archivo${demoSuffix} supera el máximo de 10 MB.`);
    }
  }

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    if (!caseId) {
      setFormError(`Seleccione un expediente${demoSuffix} válido.`);
      return;
    }
    if (fileError) {
      setFormError(fileError);
      return;
    }
    if (!selectedFile) {
      setFormError("Seleccione un archivo de imagen (JPEG/PNG) para la demostración local.");
      return;
    }

    setSubmitting(true);
    try {
      setUploadStage("hashing");
      setProgress(35);
      const created = await repository.createRecordFromFile({
        caseId,
        recordType,
        personId: recordType === "ANTE_MORTEM" ? personId || null : null,
        file: selectedFile,
      });
      if (!mounted.current) return;
      setUploadStage("registering");
      setProgress(80);
      await refresh();
      if (!mounted.current) return;
      setUploadStage("done");
      setProgress(100);
      setSelectedFile(null);
      setFileInputKey((key) => key + 1);
      notify(
        "success",
        mode === "demo"
          ? `Registro DEMO ${recordType === "ANTE_MORTEM" ? "AM" : "PM"} cargado en local: ${created.originalFileName}`
          : `Registro ${recordType === "ANTE_MORTEM" ? "AM" : "PM"} cargado en AWS: ${created.originalFileName}`,
      );
    } catch (error) {
      if (!mounted.current) return;
      const message = error instanceof Error ? error.message : "No se pudo registrar la evidencia.";
      setFormError(message);
      setUploadStage("idle");
      setProgress(0);
      notify("error", message);
    } finally {
      if (mounted.current) setSubmitting(false);
    }
  }

  function clearFilters() {
    setSearch("");
    setCaseFilter("ALL");
    setTypeFilter("ALL");
    setStatusFilter("ALL");
  }

  return (
    <div className="view-grid">
      <div>
        <section aria-labelledby="records-list-title">
          <div className="section-heading">
            <h2 id="records-list-title">Registros asociados</h2>
            <ModeBadge mode={mode} />
          </div>

          <div className="toolbar">
            <div className="field">
              <label htmlFor="record-search">Buscar archivo</label>
              <input
                id="record-search"
                className="input"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nombre o identificador…"
              />
            </div>
            <div className="field">
              <label htmlFor="record-case-filter">Expediente</label>
              <select
                id="record-case-filter"
                className="select-input"
                value={caseFilter}
                onChange={(e) => setCaseFilter(e.target.value)}
              >
                <option value="ALL">Todos</option>
                {state.cases.map((c) => (
                  <option key={c.caseId} value={c.caseId}>
                    {c.caseReference}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="record-type-filter">Tipo</label>
              <select
                id="record-type-filter"
                className="select-input"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as "ALL" | RecordType)}
              >
                <option value="ALL">Todos</option>
                <option value="ANTE_MORTEM">Ante mortem</option>
                <option value="POST_MORTEM">Post mortem</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="record-status-filter">Estado</label>
              <select
                id="record-status-filter"
                className="select-input"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "ALL" | RecordStatus)}
              >
                <option value="ALL">Todos</option>
                <option value="PENDING_UPLOAD">Pendiente de subida</option>
                <option value="UPLOADED">Subido</option>
                <option value="PROCESSING">Procesando</option>
                <option value="ANALYZED">Analizado</option>
                <option value="NOT_ASSESSABLE">No evaluable</option>
                <option value="FAILED">Fallido</option>
              </select>
            </div>
          </div>

          {state.records.length === 0 ? (
            <EmptyState
              icon={ImagePlus}
              title={mode === "demo" ? "Sin registros DEMO" : "Sin registros en AWS"}
              description={
                mode === "demo"
                  ? "Todavía no hay evidencias DEMO en este navegador. Registre la primera con el formulario de metadatos (sin subir ninguna imagen)."
                  : "Todavía no hay evidencias en el backend AWS. Registre la primera desde el formulario de subida directa a S3."
              }
            />
          ) : filteredRecords.length === 0 ? (
            <EmptyState
              icon={ImagePlus}
              title="Sin coincidencias"
              description={`Ningún registro${demoSuffix} coincide con los filtros aplicados.`}
            >
              <button type="button" className="btn btn-secondary" onClick={clearFilters}>
                Limpiar filtros
              </button>
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Archivo (metadato)</th>
                    <th scope="col">Expediente</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Persona AM</th>
                    <th scope="col">Tamaño</th>
                    <th scope="col">SHA-256</th>
                    <th scope="col">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecords.map((record) => {
                    const caseFile = state.cases.find((c) => c.caseId === record.caseId);
                    const person = record.personId
                      ? state.persons.find((p) => p.personId === record.personId)
                      : undefined;
                    return (
                      <tr key={record.recordId}>
                        <td>
                          <button
                            type="button"
                            className="row-select-button"
                            onClick={() => setSelectedRecordId(record.recordId)}
                            aria-pressed={selectedRecord?.recordId === record.recordId}
                          >
                            {record.originalFileName}
                          </button>
                        </td>
                        <td>{caseFile?.caseReference ?? record.caseId}</td>
                        <td>
                          <span
                            className={`badge ${record.recordType === "ANTE_MORTEM" ? "badge-type-am" : "badge-type-pm"}`}
                          >
                            {record.recordType === "ANTE_MORTEM" ? "Ante mortem" : "Post mortem"}
                          </span>
                        </td>
                        <td>{person ? person.displayReference : "— candidato PM"}</td>
                        <td>{formatBytes(record.sizeBytes)}</td>
                        <td>
                          {record.sha256 ? (
                            <span className="mono-small" title={record.sha256}>
                              {record.sha256.slice(0, 12)}…
                            </span>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td>
                          <StatusBadge status={record.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {selectedRecord ? (
          <section className="card" aria-labelledby="record-detail-title" style={{ marginTop: 16 }}>
            <div className="section-heading">
              <h3 id="record-detail-title">Detalle del registro seleccionado</h3>
              <ModeBadge mode={mode} />
            </div>
            <dl className="detail-grid">
              <div>
                <dt>Archivo</dt>
                <dd>{selectedRecord.originalFileName}</dd>
              </div>
              <div>
                <dt>Expediente</dt>
                <dd>
                  {state.cases.find((c) => c.caseId === selectedRecord.caseId)?.caseReference ??
                    selectedRecord.caseId}
                </dd>
              </div>
              <div>
                <dt>Tipo / persona AM</dt>
                <dd>
                  {selectedRecord.recordType === "ANTE_MORTEM" ? "Ante mortem" : "Post mortem"} ·{" "}
                  {selectedRecord.personId
                    ? (state.persons.find((p) => p.personId === selectedRecord.personId)
                        ?.displayReference ?? selectedRecord.personId)
                    : "— candidato PM"}
                </dd>
              </div>
              <div>
                <dt>Estado de carga</dt>
                <dd>
                  <StatusBadge status={selectedRecord.status} />
                </dd>
              </div>
              <div>
                <dt>Tamaño / formato</dt>
                <dd>
                  {formatBytes(selectedRecord.sizeBytes)} · {selectedRecord.contentType}
                </dd>
              </div>
              <div>
                <dt>SHA-256</dt>
                <dd className="mono-small" style={{ wordBreak: "break-all" }}>
                  {selectedRecord.sha256 ?? "—"}
                </dd>
              </div>
            </dl>
            {mode === "aws" ? (
              <>
              <p className={selectedDetailError ? "form-error-summary" : "muted"} role={selectedDetailError ? "alert" : undefined}>
                {selectedDetailError
                  ? `No se pudo consultar el detalle del análisis: ${selectedDetailError.message}${
                      selectedAnalysis?.possiblyStale
                        ? ` Se conserva el último análisis conocido (${selectedAnalysis.status}), posiblemente desactualizado.`
                        : ""
                    }`
                  : selectedAnalysis
                    ? <>
                        Estado del análisis: {selectedAnalysis.status} ·{" "}
                        <AnalysisOriginBadge simulated={selectedAnalysis.simulated} /> · Modelo:{" "}
                        {selectedAnalysis.modelId ?? "sin modelo registrado"} · Prompt:{" "}
                        {selectedAnalysis.promptVersion ?? "—"}{
                        selectedAnalysis.possiblyStale ? " (posiblemente desactualizado)" : ""
                      }.
                      </>
                    : "No hay un análisis asociado a este registro."}
              </p>
              <div className="form-actions">
                <button type="button" className="btn btn-secondary" onClick={() => void handleDownload()}>
                  Descargar original
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={analysisBusy || !["UPLOADED", "FAILED", "NOT_ASSESSABLE"].includes(selectedRecord.status)}
                  aria-busy={analysisBusy}
                  onClick={() => void handleAnalyze()}
                >
                  {analysisBusy ? "Procesando análisis…" : "Analizar evidencia (mock)"}
                </button>
                {analysisBusy ? (
                  <button type="button" className="btn btn-secondary" onClick={() => analysisController.current?.abort()}>
                    Cancelar consulta
                  </button>
                ) : null}
              </div>
              <p className="field-hint">
                El backend desplegado usa un proveedor MOCK: cualquier resultado está SIMULADO y no representa un análisis real de la imagen.
              </p>
              </>
            ) : null}
          </section>
        ) : null}
      </div>

      <div>
        <section className="card" aria-labelledby="create-record-title">
          <div className="section-heading">
            <h3 id="create-record-title">Asociar registro{demoSuffix}</h3>
            <ModeBadge mode={mode} />
          </div>
          <p className="muted">
            {mode === "demo"
              ? "Carga local DEMO: el archivo elegido no sale de este navegador; se validan formato y tamaño, se calcula el SHA-256 y solo se guardan metadatos."
              : "Subida directa al bucket S3 mediante URL prefirmada del backend; el análisis posterior usa el modo mock del servidor (SIMULADO)."}
          </p>

          {state.cases.length === 0 ? (
            <EmptyState
              icon={ImagePlus}
              title={`Sin expedientes${demoSuffix}`}
              description={`Primero cree un expediente${demoSuffix} para poder asociarle registros.`}
            >
              <button type="button" className="btn btn-primary" onClick={onNavigateCases}>
                Ir a Casos
              </button>
            </EmptyState>
          ) : (
            <form aria-label={`Asociar registro${demoSuffix}`} onSubmit={handleCreate} noValidate>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="record-case">Expediente ({mode === "demo" ? "DEMO" : "AWS"})</label>
                  <select
                    id="record-case"
                    className="select-input"
                    value={caseId}
                    onChange={(e) => {
                      setCaseId(e.target.value);
                      setPersonId("");
                      setFormError(null);
                    }}
                  >
                    {state.cases.map((c) => (
                      <option key={c.caseId} value={c.caseId}>
                        {c.caseReference}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="record-type">Tipo de registro</label>
                  <select
                    id="record-type"
                    className="select-input"
                    value={recordType}
                    onChange={(e) => handleTypeChange(e.target.value as RecordType)}
                  >
                    <option value="ANTE_MORTEM">Ante mortem (AM)</option>
                    <option value="POST_MORTEM">Post mortem (PM)</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="record-person">Persona ante mortem</label>
                  <select
                    id="record-person"
                    className="select-input"
                    value={personId}
                    onChange={(e) => setPersonId(e.target.value)}
                    disabled={recordType === "POST_MORTEM"}
                  >
                    <option value="">Seleccionar persona AM…</option>
                    {personsForFormCase.map((p) => (
                      <option key={p.personId} value={p.personId}>
                        {p.displayReference}
                      </option>
                    ))}
                  </select>
                  <span className="field-hint">
                    {recordType === "POST_MORTEM"
                      ? "PM: candidato no identificado, sin persona asociada."
                      : personsForFormCase.length === 0
                        ? "Este expediente aún no tiene personas AM: cree una en Casos."
                        : "Obligatorio en registros AM."}
                  </span>
                </div>
                <div className="field">
                  <label htmlFor="record-file">
                    Archivo de imagen ({mode === "demo" ? "DEMO local" : "directo a S3"})
                  </label>
                  <input
                    key={fileInputKey}
                    id="record-file"
                    className="input"
                    type="file"
                    accept="image/jpeg,image/png"
                    onChange={handleFileChange}
                  />
                   <span className="field-hint">
                    JPEG/PNG hasta 10 MB. DEMO conserva solo metadatos; API carga el original directamente a S3.
                  </span>
                  {selectedFile ? (
                    <span className="field-hint">
                      Seleccionado: {selectedFile.name} · {formatBytes(selectedFile.size)} ·{" "}
                      {selectedFile.type || "tipo inferido por extensión"}
                    </span>
                  ) : null}
                  {fileError ? (
                    <span className="field-error" role="alert">
                      {fileError}
                    </span>
                  ) : null}
                </div>
                {uploadStage !== "idle" ? (
                  <div className="field" style={{ flexBasis: "100%" }}>
                    <div
                      className="progress-track"
                      role="progressbar"
                      aria-label={mode === "demo" ? "Progreso de la carga local DEMO" : "Progreso de la subida a S3"}
                      aria-valuenow={progress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div className="progress-bar" style={{ width: `${progress}%` }} />
                    </div>
                    <span className="field-hint">
                      {uploadStage === "hashing" &&
                        "Calculando SHA-256 en este navegador…"}
                      {uploadStage === "registering" &&
                        (mode === "demo" ? "Registrando metadatos DEMO…" : "Confirmando la subida en AWS…")}
                      {uploadStage === "done" &&
                        (mode === "demo"
                          ? "Registro local completado (sin S3). Revise la tabla de registros."
                          : "Subida a S3 confirmada. Revise la tabla de registros.")}
                    </span>
                  </div>
                ) : null}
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
                  disabled={submitting}
                  aria-busy={submitting}
                >
                  <Plus aria-hidden="true" size={16} /> Registrar evidencia{demoSuffix}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
