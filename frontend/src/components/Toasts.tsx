import { CheckCircle2, X, XCircle } from "lucide-react";

export type ToastKind = "success" | "error";

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

/**
 * Feedback notifications: success toasts auto-dismiss (~4.5 s, handled by
 * App); error toasts persist until dismissed so critical feedback is
 * never hidden automatically.
 */
export function Toasts({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.kind}`} role="status">
          {toast.kind === "success" ? (
            <CheckCircle2 aria-hidden="true" size={17} />
          ) : (
            <XCircle aria-hidden="true" size={17} />
          )}
          <span>{toast.message}</span>
          <button
            type="button"
            className="toast-dismiss"
            aria-label={`Cerrar mensaje: ${toast.message}`}
            onClick={() => onDismiss(toast.id)}
          >
            <X aria-hidden="true" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
