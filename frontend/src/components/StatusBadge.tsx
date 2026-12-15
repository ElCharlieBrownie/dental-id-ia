import { FlaskConical } from "lucide-react";
import type { AnalysisStatus, RecordStatus } from "../types";

type AnyStatus = AnalysisStatus | RecordStatus | "OPEN" | string;

const STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendiente",
  PENDING_UPLOAD: "Pendiente de subida",
  PROCESSING: "Procesando",
  COMPLETED: "Completado",
  ANALYZED: "Analizado",
  FAILED: "Fallido",
  NOT_ASSESSABLE: "No evaluable",
  CONCORDANT: "Concordante",
  DISCREPANT: "Discrepante",
  DISCORDANT: "Discordante",
  INDETERMINATE: "Indeterminada",
  NOT_COMPARABLE: "No comparable",
  UPLOADED: "Subido",
  OPEN: "Abierto",
  CLOSED: "Cerrado",
  ACTIVE: "Activa",
};

const STATUS_TONES: Record<string, string> = {
  PENDING: "badge-warning",
  PENDING_UPLOAD: "badge-warning",
  PROCESSING: "badge-processing",
  COMPLETED: "badge-success",
  ANALYZED: "badge-success",
  CONCORDANT: "badge-success",
  FAILED: "badge-danger",
  DISCREPANT: "badge-danger",
  DISCORDANT: "badge-danger",
  INDETERMINATE: "badge-warning",
  NOT_COMPARABLE: "badge-neutral",
  NOT_ASSESSABLE: "badge-neutral",
  UPLOADED: "badge-mint",
  OPEN: "badge-mint",
  CLOSED: "badge-neutral",
  ACTIVE: "badge-mint",
};

/** Status pill with text label (never colour-only). */
export function StatusBadge({ status }: { status: AnyStatus }) {
  const tone = STATUS_TONES[status] ?? "badge-neutral";
  const label = STATUS_LABELS[status] ?? status;
  return (
    <span className={`badge ${tone}`}>
      <span className="badge-dot" aria-hidden="true" />
      {label}
    </span>
  );
}

/** SIMULADO marker (condition 6): mock results must never look real. */
export function SimulatedBadge() {
  return (
    <span className="badge badge-simulated">
      <FlaskConical aria-hidden="true" size={13} />
      Simulado
    </span>
  );
}

export function AnalysisOriginBadge({ simulated }: { simulated: boolean }) {
  return (
    <span className={`badge ${simulated ? "badge-simulated" : "badge-mint"}`}>
      <FlaskConical aria-hidden="true" size={13} />
      {simulated ? "SIMULADO" : "BEDROCK"}
    </span>
  );
}

/** DEMO marker for fictitious sample data shown in the interface. */
export function DemoBadge() {
  return <span className="badge badge-mint">DEMO</span>;
}

/** Data-origin badge that follows the active mode (never mixes sources). */
export function ModeBadge({ mode }: { mode: "demo" | "aws" }) {
  return mode === "demo" ? (
    <DemoBadge />
  ) : (
    <span className="badge badge-mint">AWS</span>
  );
}
