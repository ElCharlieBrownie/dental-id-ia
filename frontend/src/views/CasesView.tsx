import { useEffect, useMemo, useRef, useState } from "react";
import { FolderOpen, Plus, Save, Trash2, UserPlus, X } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { ModeBadge, StatusBadge } from "../components/StatusBadge";
import type { DemoState } from "../services/demoRepository";
import type { DataMode, DentalDataRepository } from "../services/dataRepository";
import type { ToastKind } from "../components/Toasts";
import type { CaseSummary } from "../types";

interface CasesViewProps {
  state: DemoState;
  mode: DataMode;
  repository: DentalDataRepository;
  refresh: () => Promise<void>;
  notify: (kind: ToastKind, message: string) => void;
  onDeleteCase: (caseFile: CaseSummary) => void;
}

const REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9\-_]*$/;

export function CasesView({ state, mode, repository, refresh, notify, onDeleteCase }: CasesViewProps) {
  const demoSuffix = mode === "demo" ? " DEMO" : "";
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "OPEN" | "CLOSED">("ALL");
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);

  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");
  const [referenceError, setReferenceError] = useState<string | null>(null);
  const [createFormError, setCreateFormError] = useState<string | null>(null);

  const [editDescription, setEditDescription] = useState("");
  const [editStatus, setEditStatus] = useState<"OPEN" | "CLOSED">("OPEN");
  const [editError, setEditError] = useState<string | null>(null);

  const [personReference, setPersonReference] = useState("");
  const [personReferenceError, setPersonReferenceError] = useState<string | null>(null);
  const [personFormError, setPersonFormError] = useState<string | null>(null);

  const [pendingOp, setPendingOp] = useState<"create" | "edit" | "person" | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function clearAllFormErrors() {
    setReferenceError(null);
    setCreateFormError(null);
    setEditError(null);
    setPersonReferenceError(null);
    setPersonFormError(null);
  }

  function referenceFieldError(value: string): string | null {
    const trimmed = value.trim();
    if (!trimmed) return "La referencia interna es obligatoria.";
    if (!REFERENCE_PATTERN.test(trimmed)) {
      return "La referencia solo puede contener letras, números, guiones y guiones bajos, sin espacios.";
    }
    return null;
  }

  function personFieldError(value: string): string | null {
    const trimmed = value.trim();
    if (!trimmed) return "La referencia de la persona AM es obligatoria.";
    if (!REFERENCE_PATTERN.test(trimmed)) {
      return "La referencia solo puede contener letras, números, guiones y guiones bajos, sin espacios.";
    }
    return null;
  }

  const selectedCase =
    state.cases.find((c) => c.caseId === selectedCaseId) ?? state.cases[0] ?? null;

  useEffect(() => {
    setEditDescription(selectedCase?.description ?? "");
    setEditStatus(selectedCase?.status === "CLOSED" ? "CLOSED" : "OPEN");
    setPersonReference("");
    clearAllFormErrors();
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

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (pendingOp) return;
    setReferenceError(null);
    setCreateFormError(null);
    const fieldError = referenceFieldError(reference);
    if (fieldError) {
      setReferenceError(fieldError);
      return;
    }
    setPendingOp("create");
    try {
      const created = await repository.createCase({
        caseReference: reference.trim(),
        description: description.trim() || undefined,
      });
      if (!mounted.current) return;
      await refresh();
      if (!mounted.current) return;
      setSelectedCaseId(created.caseId);
      setReference("");
      setDescription("");
      clearAllFormErrors();
      notify("success", `Expediente${demoSuffix} creado: ${created.caseReference}`);
    } catch (error) {
      if (!mounted.current) return;
      const details = (error as { details?: Array<{ field: string }> }).details;
      if (details?.some((d) => d.field.includes("caseReference"))) {
        setReferenceError("La referencia interna no es válida o ya existe.");
      } else {
        setCreateFormError(
          error instanceof Error ? error.message : "No se pudo crear el expediente.",
        );
      }
      notify(
        "error",
        error instanceof Error ? error.message : "No se pudo crear el expediente.",
      );
    } finally {
      if (mounted.current) setPendingOp(null);
    }
  }

  async function handleSaveEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedCase || pendingOp) return;
    setEditError(null);
    setPendingOp("edit");
    try {
      await repository.updateCase(selectedCase.caseId, {
        description: editDescription,
        status: editStatus,
      });
      if (!mounted.current) return;
      await refresh();
      if (!mounted.current) return;
      clearAllFormErrors();
      notify("success", `Expediente${demoSuffix} actualizado: ${selectedCase.caseReference}`);
    } catch (error) {
      if (!mounted.current) return;
      const message = error instanceof Error ? error.message : "No se pudo guardar el cambio.";
      setEditError(message);
      notify("error", message);
    } finally {
      if (mounted.current) setPendingOp(null);
    }
  }

  async function handleAddPerson(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedCase || pendingOp) return;
    setPersonReferenceError(null);
    setPersonFormError(null);
    const fieldError = personFieldError(personReference);
    if (fieldError) {
      setPersonReferenceError(fieldError);
      return;
    }
    setPendingOp("person");
    try {
      const person = await repository.createPerson(selectedCase.caseId, personReference);
      if (!mounted.current) return;
      await refresh();
      if (!mounted.current) return;
      setPersonReference("");
      clearAllFormErrors();
      notify("success", `Persona AM${demoSuffix} asociada: ${person.displayReference}`);
    } catch (error) {
      if (!mounted.current) return;
      const details = (error as { details?: Array<{ field: string }> }).details;
      if (details?.some((d) => d.field.includes("displayReference"))) {
        setPersonReferenceError("La referencia de la persona AM no es válida o ya existe.");
      } else {
        setPersonFormError(
          error instanceof Error ? error.message : "No se pudo asociar la persona.",
        );
      }
      notify(
        "error",
        error instanceof Error ? error.message : "No se pudo asociar la persona.",
      );
    } finally {
      if (mounted.current) setPendingOp(null);
    }
  }

  return (
    <div className="view-grid">
      <div>
        <section className="card" aria-labelledby="create-case-title">
          <div className="section-heading">
            <h3 id="create-case-title">Crear expediente{demoSuffix}</h3>
            <ModeBadge mode={mode} />
          </div>
          <form aria-label={`Crear expediente${demoSuffix}`} onSubmit={handleCreate} noValidate>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="case-reference">Referencia interna</label>
                <input
                  id="case-reference"
                  className="input"
                  type="text"
                  value={reference}
                  onChange={(e) => {
                    setReference(e.target.value);
                    if (referenceFieldError(e.target.value) === null) {
                      setReferenceError(null);
                      setCreateFormError(null);
                    }
                  }}
                  placeholder={mode === "demo" ? "p. ej., DEMO-CASO-004" : "p. ej., CASO-2026-001"}
                  aria-invalid={referenceError ? true : undefined}
                  aria-describedby={
                    referenceError ? "case-reference-error case-reference-hint" : "case-reference-hint"
                  }
                />
                <span className="field-hint" id="case-reference-hint">
                  Sin nombre ni documento de identidad de personas.
                </span>
                {referenceError ? (
                  <span className="field-error" id="case-reference-error" role="alert">
                    {referenceError}
                  </span>
                ) : null}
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
            {createFormError ? (
              <p className="form-error-summary" role="alert">
                {createFormError}
                <button
                  type="button"
                  className="form-error-dismiss"
                  aria-label="Cerrar mensaje de error"
                  onClick={() => setCreateFormError(null)}
                >
                  <X aria-hidden="true" size={14} />
                </button>
              </p>
            ) : null}
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={pendingOp !== null} aria-busy={pendingOp === "create"}>
                <Plus aria-hidden="true" size={16} /> Crear expediente{demoSuffix}
              </button>
            </div>
          </form>
        </section>

        <section aria-labelledby="cases-list-title" style={{ marginTop: 20 }}>
          <div className="section-heading">
            <h2 id="cases-list-title">Expedientes</h2>
            <ModeBadge mode={mode} />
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
              title={`Sin expedientes${demoSuffix}`}
              description={
                mode === "demo"
                  ? "Todavía no hay expedientes en este navegador. Cree el primero con el formulario superior o restaure los datos de demostración desde el panel general."
                  : "La API AWS no devolvió expedientes. Cree el primero con el formulario superior."
              }
            />
          ) : filteredCases.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title="Sin coincidencias"
              description={`Ningún expediente${demoSuffix} coincide con la búsqueda o el filtro aplicados.`}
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

              <h4>Registros asociados{mode === "demo" ? " (DEMO)" : ""}</h4>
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

              <form aria-label={`Asociar persona AM${demoSuffix}`} onSubmit={handleAddPerson} noValidate>
                <div className="field" style={{ marginTop: 12 }}>
                  <label htmlFor="person-reference">Nueva referencia de persona AM</label>
                  <input
                    id="person-reference"
                    className="input"
                    type="text"
                    value={personReference}
                    onChange={(e) => {
                      setPersonReference(e.target.value);
                      if (personFieldError(e.target.value) === null) {
                        setPersonReferenceError(null);
                        setPersonFormError(null);
                      }
                    }}
                    placeholder={mode === "demo" ? "p. ej., AM-DEMO-900" : "p. ej., AM-001"}
                    disabled={selectedCase.status === "CLOSED"}
                    aria-invalid={personReferenceError ? true : undefined}
                    aria-describedby={
                      personReferenceError ? "person-reference-error" : undefined
                    }
                  />
                  <span className="field-hint">
                    Referencia opaca; nunca un nombre ni documento real.
                  </span>
                  {personReferenceError ? (
                    <span className="field-error" id="person-reference-error" role="alert">
                      {personReferenceError}
                    </span>
                  ) : null}
                </div>
                {personFormError ? (
                  <p className="form-error-summary" role="alert">
                    {personFormError}
                    <button
                      type="button"
                      className="form-error-dismiss"
                      aria-label="Cerrar mensaje de error"
                      onClick={() => setPersonFormError(null)}
                    >
                      <X aria-hidden="true" size={14} />
                    </button>
                  </p>
                ) : null}
                <div className="form-actions">
                  <button
                    type="submit"
                    className="btn btn-secondary"
                    disabled={selectedCase.status === "CLOSED" || pendingOp !== null}
                    aria-busy={pendingOp === "person"}
                  >
                    <UserPlus aria-hidden="true" size={16} /> Asociar persona AM
                  </button>
                </div>
                {selectedCase.status === "CLOSED" ? (
                  <p className="muted">Este expediente{demoSuffix} está cerrado: no admite nuevas asociaciones.</p>
                ) : null}
              </form>
            </section>

            <section className="card" aria-labelledby="case-edit-title" style={{ marginTop: 20 }}>
              <div className="section-heading">
                <h3 id="case-edit-title">Editar campos permitidos</h3>
                <ModeBadge mode={mode} />
              </div>
              <form aria-label={`Editar expediente${demoSuffix}`} onSubmit={handleSaveEdit} noValidate>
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
                    <button
                      type="button"
                      className="form-error-dismiss"
                      aria-label="Cerrar mensaje de error"
                      onClick={() => setEditError(null)}
                    >
                      <X aria-hidden="true" size={14} />
                    </button>
                  </p>
                ) : null}
                <div className="form-actions">
                  {mode === "demo" ? (
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => onDeleteCase(selectedCase)}
                    >
                      <Trash2 aria-hidden="true" size={16} /> Eliminar DEMO…
                    </button>
                  ) : null}
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={pendingOp !== null}
                    aria-busy={pendingOp === "edit"}
                  >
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
            description={
              mode === "demo"
                ? "Cree o restaure un expediente DEMO para ver su detalle y asociar personas y registros."
                : "Cree un expediente en AWS para ver su detalle y asociar personas y registros."
            }
          />
        )}
      </div>
    </div>
  );
}
