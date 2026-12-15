import { DemoBadge } from "./StatusBadge";

interface HeaderProps {
  title: string;
  context: string;
  mode: "demo" | "aws";
}

/** Section header with operator identity (no real auth in the MVP). */
export function Header({ title, context, mode }: HeaderProps) {
  return (
    <header className="topbar">
      <div>
        <h1>{title}</h1>
        <p className="topbar-context">{context}</p>
      </div>
      <div className="operator-chip">
        <div className="operator-meta">
          <span className="operator-name">Operador</span>
          <span className="operator-role">
            {mode === "demo" ? "Sesión local DEMO" : "Sesión AWS (análisis mock)"}
          </span>
        </div>
        <span className="operator-avatar" aria-hidden="true">
          OP
        </span>
        {mode === "demo" ? (
          <DemoBadge />
        ) : (
          <span className="badge badge-mint">AWS</span>
        )}
      </div>
    </header>
  );
}
