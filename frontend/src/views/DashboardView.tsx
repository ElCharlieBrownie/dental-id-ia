import { useState } from "react";
import { FolderOpen, ImagePlus, Info, Play, RotateCcw, ScanLine, UserRound } from "lucide-react";
import type { ConsoleView } from "../components/Sidebar";
import { StatCard } from "../components/StatCard";
import { ModeBadge, StatusBadge } from "../components/StatusBadge";
import { EmptyState } from "../components/EmptyState";
import type { DemoState } from "../services/demoRepository";

interface DashboardViewProps {
  state: DemoState;
  mode: "demo" | "aws";
  onResetDemo: () => void;
  onNavigateCases: () => void;
  onNavigateSection: (view: ConsoleView) => void;
}

/** Panel general with live DEMO-repository data (no backend yet). */
export function DashboardView({
  state,
  mode,
  onResetDemo,
  onNavigateCases,
  onNavigateSection,
}: DashboardViewProps) {
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const selectedCase =
    state.cases.find((c) => c.caseId === selectedCaseId) ?? state.cases[0] ?? null;

  const amCount = state.records.filter((r) => r.recordType === "ANTE_MORTEM").length;
  const pmCount = state.records.filter((r) => r.recordType === "POST_MORTEM").length;
  const analyzedCount = state.records.filter((r) => r.status === "ANALYZED").length;

  return (
    <>
      <div className="demo-strip" role="note">
        <Info aria-hidden="true" size={16} />
        <span>
          {mode === "demo" ? (
            <>
              Datos <strong>ficticios de demostración (DEMO / SIMULADO)</strong> guardados solo en
              este navegador. Sin pacientes reales y sin conexión con el backend todavía.
            </>
          ) : (
            <>
              Datos <strong>del backend AWS</strong> (us-east-2), sin datos reales de pacientes.
              Cada análisis muestra su procedencia y modelo registrados.
            </>
          )}
        </span>
        <ModeBadge mode={mode} />
        {mode === "demo" ? (
          <button
            type="button"
            className="btn btn-secondary btn-small"
            onClick={onResetDemo}
            style={{ marginLeft: "auto" }}
          >
            <RotateCcw aria-hidden="true" size={14} /> Restaurar datos DEMO…
          </button>
        ) : null}
      </div>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={() => onNavigateSection("cases")}
        >
          <FolderOpen aria-hidden="true" size={15} /> Nuevo expediente DEMO
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={() => onNavigateSection("records")}
        >
          <ImagePlus aria-hidden="true" size={15} /> Registrar evidencia DEMO
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={() => onNavigateSection("comparison")}
        >
          <Play aria-hidden="true" size={15} /> Comparar AM/PM
        </button>
      </div>

      <section className="stats-grid" aria-label="Indicadores DEMO">
        <StatCard
          icon={FolderOpen}
          label={mode === "demo" ? "Expedientes DEMO" : "Expedientes (AWS)"}
          value={String(state.cases.length)}
          hint={mode === "demo" ? "Creados en este navegador" : "Desde el backend AWS"}
        />
        <StatCard
          icon={ImagePlus}
          label="Registros AM/PM"
          value={String(state.records.length)}
          hint={`${amCount} ante mortem · ${pmCount} post mortem`}
        />
        <StatCard
          icon={UserRound}
          label="Personas AM asociadas"
          value={String(state.persons.length)}
          hint={mode === "demo" ? "Referencias ficticias DEMO" : "Referencias opacas (sin datos reales)"}
        />
        <StatCard
          icon={ScanLine}
          label="Registros analizados (demo)"
          value={String(analyzedCount)}
          hint={mode === "demo" ? "Semilla DEMO · sin IA en esta fase" : "Modo mock del servidor · sin Bedrock"}
        />
      </section>

      <section aria-labelledby="dashboard-cases-title">
        <div className="section-heading">
          <h2 id="dashboard-cases-title">Expedientes</h2>
          <ModeBadge mode={mode} />
        </div>

        {state.cases.length === 0 ? (
          <EmptyState
            icon={FolderOpen}
            title={mode === "demo" ? "Sin expedientes DEMO" : "Sin expedientes en AWS"}
            description={
              mode === "demo"
                ? "Todavía no hay expedientes en este navegador. Cree el primero desde la sección Casos o restaure los datos de demostración."
                : "La API AWS no devolvió expedientes. Cree el primero desde la sección Casos."
            }
          >
            <button type="button" className="btn btn-primary" onClick={onNavigateCases}>
              Ir a Casos
            </button>
          </EmptyState>
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Referencia</th>
                    <th scope="col">Descripción (ficticia)</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Personas AM</th>
                    <th scope="col">Registros</th>
                  </tr>
                </thead>
                <tbody>
                  {state.cases.map((caseFile) => (
                    <tr
                      key={caseFile.caseId}
                      className={selectedCase?.caseId === caseFile.caseId ? "row-selected" : ""}
                    >
                      <td>
                        <button
                          type="button"
                          className="row-select-button"
                          onClick={() => setSelectedCaseId(caseFile.caseId)}
                          aria-pressed={selectedCase?.caseId === caseFile.caseId}
                        >
                          {caseFile.caseReference}
                        </button>
                      </td>
                      <td>{caseFile.description ?? "—"}</td>
                      <td>
                        <StatusBadge status={caseFile.status} />
                      </td>
                      <td>{state.persons.filter((p) => p.caseId === caseFile.caseId).length}</td>
                      <td>{state.records.filter((r) => r.caseId === caseFile.caseId).length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selectedCase ? (
              <section className="card" aria-labelledby="dashboard-detail-title" style={{ marginTop: 16 }}>
                <div className="section-heading">
                  <h3 id="dashboard-detail-title">Detalle · {selectedCase.caseReference}</h3>
                  <ModeBadge mode={mode} />
                </div>
                <dl className="detail-grid">
                  <div>
                    <dt>Estado</dt>
                    <dd>
                      <StatusBadge status={selectedCase.status} />
                    </dd>
                  </div>
                  <div>
                    <dt>Descripción</dt>
                    <dd>{selectedCase.description ?? "—"}</dd>
                  </div>
                  <div>
                    <dt>Personas AM</dt>
                    <dd>
                      {state.persons
                        .filter((p) => p.caseId === selectedCase.caseId)
                        .map((p) => p.displayReference)
                        .join(", ") || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt>Registros</dt>
                    <dd>{state.records.filter((r) => r.caseId === selectedCase.caseId).length}</dd>
                  </div>
                  <div>
                    <dt>Creado</dt>
                    <dd>{new Date(selectedCase.createdAt).toLocaleString("es")}</dd>
                  </div>
                  <div>
                    <dt>Origen</dt>
                    <dd>{mode === "demo" ? "DEMO local (localStorage)" : "Backend AWS (DynamoDB)"}</dd>
                  </div>
                </dl>
              </section>
            ) : null}
          </>
        )}
      </section>

      <section aria-labelledby="dashboard-records-title">
        <div className="section-heading">
          <h2 id="dashboard-records-title">
            Registros recientes{mode === "demo" ? " (DEMO)" : ""}
          </h2>
          <ModeBadge mode={mode} />
        </div>
        {state.records.length === 0 ? (
          <EmptyState
            icon={ImagePlus}
            title={mode === "demo" ? "Sin registros DEMO" : "Sin registros en AWS"}
            description={
              mode === "demo"
                ? "Asocie el primer registro desde la sección Registros dentales (solo metadatos, sin subir imágenes)."
                : "Asocie el primer registro desde la sección Registros dentales (subida directa a S3)."
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Archivo (metadato)</th>
                  <th scope="col">Expediente</th>
                  <th scope="col">Tipo</th>
                  <th scope="col">Estado</th>
                </tr>
              </thead>
              <tbody>
                {state.records.slice(0, 6).map((record) => (
                  <tr key={record.recordId}>
                    <td>{record.originalFileName}</td>
                    <td>
                      {state.cases.find((c) => c.caseId === record.caseId)?.caseReference ??
                        record.caseId}
                    </td>
                    <td>
                      <span
                        className={`badge ${record.recordType === "ANTE_MORTEM" ? "badge-type-am" : "badge-type-pm"}`}
                      >
                        {record.recordType === "ANTE_MORTEM" ? "Ante mortem" : "Post mortem"}
                      </span>
                    </td>
                    <td>
                      <StatusBadge status={record.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
