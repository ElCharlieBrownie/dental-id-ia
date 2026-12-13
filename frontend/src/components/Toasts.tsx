import { CheckCircle2, XCircle } from "lucide-react";

export type ToastKind = "success" | "error";

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

/** Discrete success/error notifications (aria-live). */
export function Toasts({ toasts }: { toasts: Toast[] }) {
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
        </div>
      ))}
    </div>
  );
}
