import { AlertTriangle } from "lucide-react";

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
}

/** Accessible confirmation before destructive DEMO operations. */
export function ConfirmDialog({
  request,
  onCancel,
}: {
  request: ConfirmRequest | null;
  onCancel: () => void;
}) {
  if (!request) return null;

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div
        className="modal-card card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="section-heading">
          <AlertTriangle aria-hidden="true" size={20} color="#9c2b2b" />
          <h3 id="confirm-title">{request.title}</h3>
        </div>
        <p id="confirm-message" className="muted">
          {request.message}
        </p>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel} autoFocus>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              request.onConfirm();
              onCancel();
            }}
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
