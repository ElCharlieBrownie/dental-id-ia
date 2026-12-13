import { useMemo, useState } from "react";
import { ImagePlus, Plus } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { DemoBadge, StatusBadge } from "../components/StatusBadge";
import { MAX_DEMO_IMAGE_BYTES, type DemoRepository, type DemoState } from "../services/demoRepository";
import type { ToastKind } from "../components/Toasts";
import type { RecordStatus, RecordType } from "../types";

interface RecordsViewProps {
  state: DemoState;
  repository: DemoRepository;
  refresh: () => void;
  notify: (kind: ToastKind, message: string) => void;
  onNavigateCases: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function RecordsView({
  state,
  repository,
  refresh,
  notify,
  onNavigateCases,
}: RecordsViewProps) {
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
  const [progress, setProgress] = useState(0);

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

  function handleTypeChange(nextType: RecordType) {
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
      setFileError("El archivo DEMO supera el máximo de 10 MB.");
    }
  }

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);

    if (!caseId) {
      setFormError("Seleccione un expediente DEMO válido.");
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

    try {
      setUploadStage("hashing");
      setProgress(35);
      const created = await repository.createRecordFromFile({
        caseId,
        recordType,
        personId: recordType === "ANTE_MORTEM" ? personId || null : null,
        file: selectedFile,
      });
      setUploadStage("registering");
      setProgress(80);
      refresh();
      setUploadStage("done");
      setProgress(100);
      setSelectedFile(null);
      setFileInputKey((key) => key + 1);
      notify(
        "success",
        `Registro DEMO ${recordType === "ANTE_MORTEM" ? "AM" : "PM"} cargado en local: ${created.originalFileName}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo registrar la evidencia.";
      setFormError(message);
      setUploadStage("idle");
      setProgress(0);
      notify("error", message);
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
            <DemoBadge />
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
              title="Sin registros DEMO"
              description="Todavía no hay evidencias DEMO en este navegador. Registre la primera con el formulario de metadatos (sin subir ninguna imagen)."
            />
          ) : filteredRecords.length === 0 ? (
            <EmptyState
              icon={ImagePlus}
              title="Sin coincidencias"
              description="Ningún registro DEMO coincide con los filtros aplicados."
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
              <DemoBadge />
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
          </section>
        ) : null}
      </div>

      <div>
        <section className="card" aria-labelledby="create-record-title">
          <div className="section-heading">
            <h3 id="create-record-title">Asociar registro DEMO</h3>
            <DemoBadge />
          </div>
          <p className="muted">
            Carga local DEMO: el archivo elegido no sale de este navegador; se validan formato y
            tamaño, se calcula el SHA-256 y solo se guardan metadatos. La subida real a S3
            (backend ya preparado con adaptador *mock*) llegará tras un despliegue autorizado.
          </p>

          {state.cases.length === 0 ? (
            <EmptyState
              icon={ImagePlus}
              title="Sin expedientes DEMO"
              description="Primero cree un expediente DEMO para poder asociarle registros."
            >
              <button type="button" className="btn btn-primary" onClick={onNavigateCases}>
                Ir a Casos
              </button>
            </EmptyState>
          ) : (
            <form aria-label="Asociar registro DEMO" onSubmit={handleCreate} noValidate>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="record-case">Expediente (DEMO)</label>
                  <select
                    id="record-case"
                    className="select-input"
                    value={caseId}
                    onChange={(e) => {
                      setCaseId(e.target.value);
                      setPersonId("");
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
                  <label htmlFor="record-file">Archivo de imagen (DEMO local)</label>
                  <input
                    key={fileInputKey}
                    id="record-file"
                    className="input"
                    type="file"
                    accept="image/jpeg,image/png"
                    onChange={handleFileChange}
                  />
                  <span className="field-hint">
                    JPEG/PNG hasta 10 MB. El archivo no sale de este navegador: solo se calculan
                    metadatos y SHA-256 en local.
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
                      aria-label="Progreso de la carga local DEMO"
                      aria-valuenow={progress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div className="progress-bar" style={{ width: `${progress}%` }} />
                    </div>
                    <span className="field-hint">
                      {uploadStage === "hashing" &&
                        "Calculando SHA-256 en este navegador…"}
                      {uploadStage === "registering" && "Registrando metadatos DEMO…"}
                      {uploadStage === "done" &&
                        "Registro local completado (sin S3). Revise la tabla de registros."}
                    </span>
                  </div>
                ) : null}
              </div>
              {formError ? (
                <p className="form-error-summary" role="alert">
                  {formError}
                </p>
              ) : null}
              <div className="form-actions">
                <button type="submit" className="btn btn-primary">
                  <Plus aria-hidden="true" size={16} /> Registrar evidencia DEMO
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
