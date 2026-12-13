import { DemoBadge } from "./StatusBadge";

interface HeaderProps {
  title: string;
  context: string;
}

/** Section header with operator identity (DEMO session, no real auth). */
export function Header({ title, context }: HeaderProps) {
  return (
    <header className="topbar">
      <div>
        <h1>{title}</h1>
        <p className="topbar-context">{context}</p>
      </div>
      <div className="operator-chip">
        <div className="operator-meta">
          <span className="operator-name">Operador</span>
          <span className="operator-role">Sesión local de demostración</span>
        </div>
        <span className="operator-avatar" aria-hidden="true">
          OP
        </span>
        <DemoBadge />
      </div>
    </header>
  );
}
