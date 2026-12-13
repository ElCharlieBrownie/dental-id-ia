import { useEffect, useMemo, useState } from "react";
import { FolderOpen, Plus, Save, Trash2, UserPlus } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { DemoBadge, StatusBadge } from "../components/StatusBadge";
import type { DemoRepository, DemoState } from "../services/demoRepository";
import type { ToastKind } from "../components/Toasts";
import type { CaseSummary } from "../types";

interface CasesViewProps {
  state: DemoState;
  repository: DemoRepository;
  refresh: () => void;
  notify: (kind: ToastKind, message: string) => void;
  onDeleteCase: (caseFile: CaseSummary) => void;
}

const REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9\-_]*$/;

export function CasesView({ state, repository, refresh, notify, onDeleteCase }: CasesViewProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "OPEN" | "CLOSED">("ALL");
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);

  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);

  const [editDescription, setEditDescription] = useState("");
  const [editStatus, setEditStatus] = useState<"OPEN" | "CLOSED">("OPEN");
  const [editError, setEditError] = useState<string | null>(null);

  const [personReference, setPersonReference] = useState("");
  const [personError, setPersonError] = useState<string | null>(null);

  const selectedCase =
    state.cases.find((c) => c.caseId === selectedCaseId) ?? state.cases[0] ?? null;

  useEffect(() => {
    setEditDescription(selectedCase?.description ?? "");
    setEditStatus(selectedCase?.status === "CLOSED" ? "CLOSED" : "OPEN");
    setPersonReference("");
    setPersonError(null);
    setEditError(null);
    // Sync the edit form only when the selected case changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCase?.caseId]);

  const filteredCases = useMemo(() => {
    const term = search.trim().toLowerCase();
    return state.cases.filter((c) => {
      const matchesStatus = statusFilter === "ALL" || c.status === statusFilter;
      const matchesSearch =
        !term ||
        c.caseReference.toLowerCase().includes(term) ||
        (c.description ?? "").toLowerCase().includes(term);
      return matchesStatus && matchesSearch;
    });
  }, [state.cases, search, statusFilter]);

  const personsOfSelected = selectedCase
    ? state.persons.filter((p) => p.caseId === selectedCase.caseId)
    : [];
  const recordsOfSelected = selectedCase
    ? state.records.filter((r) => r.caseId === selectedCase.caseId)
    : [];

  function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setCreateError(null);
    const trimmed = reference.trim();
    if (!trimmed) {
      setCreateError("La referencia interna es obligatoria.");
      return;
    }
    if (!REFERENCE_PATTERN.test(trimmed)) {
      setCreateError(
        "La referencia solo puede contener letras, números, guiones y guiones bajos, sin espacios.",
      );
      return;
    }
    try {
      const created = repository.createCase({
        caseReference: trimmed,
        description: description.trim() || undefined,
      });
      refresh();
      setSelectedCaseId(created.caseId);
      setReference("");
      setDescription("");
      notify("success", `Expediente DEMO creado: ${created.caseReference}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo crear el expediente.";
      setCreateError(message);
      notify("error", message);
    }
  }

  function handleSaveEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedCase) return;
    setEditError(null);
    try {
      repository.updateCase(selectedCase.caseId, {
        description: editDescription,
        status: editStatus,
      });
      refresh();
      notify("success", `Expediente DEMO actualizado: ${selectedCase.caseReference}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo guardar el cambio.";
      setEditError(message);
      notify("error", message);
    }
  }

  function handleAddPerson(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedCase) return;
    setPersonError(null);
    try {
      const person = repository.createPerson(selectedCase.caseId, personReference);
      refresh();
      setPersonReference("");
      notify("success", `Persona AM DEMO asociada: ${person.displayReference}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo asociar la persona.";
      setPersonError(message);
      notify("error", message);
    }
  }

  return (
    <div className="view-grid">
      <div>
        <section className="card" aria-labelledby="create-case-title">
          <div className="section-heading">
            <h3 id="create-case-title">Crear expediente DEMO</h3>
            <DemoBadge />
          </div>
          <form aria-label="Crear expediente DEMO" onSubmit={handleCreate} noValidate>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="case-reference">Referencia interna</label>
                <input
                  id="case-reference"
                  className="input"
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="p. ej., DEMO-CASO-004"
                  aria-describedby="case-reference-hint"
                />
                <span className="field-hint" id="case-reference-hint">
                  Sin nombre ni documento de identidad de personas.
                </span>
              </div>
              <div className="field">
                <label htmlFor="case-description">Descripción (opcional)</label>
                <textarea
                  id="case-description"
                  className="textarea-input"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Contexto ficticio de la demostración"
                />
              </div>
            </div>
            {createError ? (
              <p className="form-error-summary" role="alert">
                {createError}
              </p>
            ) : null}
            <div className="form-actions">
              <button type="submit" className="btn btn-primary">
                <Plus aria-hidden="true" size={16} /> Crear expediente DEMO
              </button>
            </div>
          </form>
        </section>

        <section aria-labelledby="cases-list-title" style={{ marginTop: 20 }}>
          <div className="section-heading">
            <h2 id="cases-list-title">Expedientes</h2>
            <DemoBadge />
          </div>

          <div className="toolbar">
            <div className="field">
              <label htmlFor="case-search">Buscar</label>
              <input
                id="case-search"
                className="input"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Referencia o descripción…"
              />
            </div>
            <div className="field">
              <label htmlFor="case-status-filter">Estado</label>
              <select
                id="case-status-filter"
                className="select-input"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "ALL" | "OPEN" | "CLOSED")}
              >
                <option value="ALL">Todos</option>
                <option value="OPEN">Abiertos</option>
                <option value="CLOSED">Cerrados</option>
              </select>
            </div>
          </div>

          {state.cases.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title="Sin expedientes DEMO"
              description="Todavía no hay expedientes en este navegador. Cree el primero con el formulario superior o restaure los datos de demostración desde el panel general."
            />
          ) : filteredCases.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title="Sin coincidencias"
              description="Ningún expediente DEMO coincide con la búsqueda o el filtro aplicados."
            >
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setSearch("");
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
                    <th scope="col">Referencia</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Personas AM</th>
                    <th scope="col">Registros</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCases.map((caseFile) => (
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
          )}
        </section>
      </div>

      <div>
        {selectedCase ? (
          <>
            <section className="card" aria-labelledby="case-detail-title">
              <div className="section-heading">
                <h3 id="case-detail-title">Detalle · {selectedCase.caseReference}</h3>
                <DemoBadge />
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
                  <dd>{personsOfSelected.length}</dd>
                </div>
                <div>
                  <dt>Registros</dt>
                  <dd>{recordsOfSelected.length}</dd>
                </div>
              </dl>

              <h4>Personas ante mortem asociadas</h4>
              {personsOfSelected.length > 0 ? (
                <ul className="chip-list">
                  {personsOfSelected.map((person) => (
                    <li key={person.personId}>{person.displayReference}</li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Sin personas AM asociadas todavía.</p>
              )}

              <h4>Registros asociados (DEMO)</h4>
              {recordsOfSelected.length > 0 ? (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {recordsOfSelected.map((record) => (
                    <li key={record.recordId}>
                      {record.originalFileName} ·{" "}
                      {record.recordType === "ANTE_MORTEM" ? "AM" : "PM"} ·{" "}
                      <StatusBadge status={record.status} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Sin registros asociados todavía.</p>
              )}

              <form aria-label="Asociar persona AM DEMO" onSubmit={handleAddPerson} noValidate>
                <div className="field" style={{ marginTop: 12 }}>
                  <label htmlFor="person-reference">Nueva referencia de persona AM</label>
                  <input
                    id="person-reference"
                    className="input"
                    type="text"
                    value={personReference}
                    onChange={(e) => setPersonReference(e.target.value)}
                    placeholder="p. ej., AM-DEMO-900"
                    disabled={selectedCase.status === "CLOSED"}
                  />
                  <span className="field-hint">
                    Referencia opaca ficticia; nunca un nombre ni documento real.
                  </span>
                </div>
                {personError ? (
                  <p className="field-error" role="alert">
                    {personError}
                  </p>
                ) : null}
                <div className="form-actions">
                  <button
                    type="submit"
                    className="btn btn-secondary"
                    disabled={selectedCase.status === "CLOSED"}
                  >
                    <UserPlus aria-hidden="true" size={16} /> Asociar persona AM
                  </button>
                </div>
                {selectedCase.status === "CLOSED" ? (
                  <p className="muted">Este expediente DEMO está cerrado: no admite nuevas asociaciones.</p>
                ) : null}
              </form>
            </section>

            <section className="card" aria-labelledby="case-edit-title" style={{ marginTop: 20 }}>
              <div className="section-heading">
                <h3 id="case-edit-title">Editar campos permitidos</h3>
                <DemoBadge />
              </div>
              <form aria-label="Editar expediente DEMO" onSubmit={handleSaveEdit} noValidate>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="edit-description">Descripción</label>
                    <textarea
                      id="edit-description"
                      className="textarea-input"
                      rows={2}
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="edit-status">Estado</label>
                    <select
                      id="edit-status"
                      className="select-input"
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as "OPEN" | "CLOSED")}
                    >
                      <option value="OPEN">Abierto</option>
                      <option value="CLOSED">Cerrado</option>
                    </select>
                    <span className="field-hint">La referencia interna no se puede modificar.</span>
                  </div>
                </div>
                {editError ? (
                  <p className="form-error-summary" role="alert">
                    {editError}
                  </p>
                ) : null}
                <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => onDeleteCase(selectedCase)}
                  >
                    <Trash2 aria-hidden="true" size={16} /> Eliminar DEMO…
                  </button>
                  <button type="submit" className="btn btn-primary">
                    <Save aria-hidden="true" size={16} /> Guardar cambios
                  </button>
                </div>
              </form>
            </section>
          </>
        ) : (
          <EmptyState
            icon={FolderOpen}
            title="Sin expediente seleccionado"
            description="Cree o restaure un expediente DEMO para ver su detalle y asociar personas y registros."
          />
        )}
      </div>
    </div>
  );
}
