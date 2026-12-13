import { FileText, FlaskConical, FolderOpen, ImagePlus, LayoutDashboard } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { BrandWordmark } from "./Logo";

export type ConsoleView = "dashboard" | "cases" | "records" | "comparison";

export const NAV_ITEMS: ReadonlyArray<{ id: ConsoleView; label: string; icon: LucideIcon }> = [
  { id: "dashboard", label: "Panel general", icon: LayoutDashboard },
  { id: "cases", label: "Casos", icon: FolderOpen },
  { id: "records", label: "Registros dentales", icon: ImagePlus },
  { id: "comparison", label: "Comparación e informe", icon: FileText },
];

interface SidebarProps {
  view: ConsoleView;
  onNavigate: (view: ConsoleView) => void;
}

export function Sidebar({ view, onNavigate }: SidebarProps) {
  return (
    <aside className="sidebar">
      <BrandWordmark />

      <nav className="side-nav" aria-label="Principal">
        <p className="side-nav-label">Exploración</p>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={active ? "nav-item active" : "nav-item"}
              aria-current={active ? "page" : undefined}
              onClick={() => onNavigate(item.id)}
            >
              <Icon aria-hidden="true" size={18} />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <div className="side-card">
          <h3>
            <FlaskConical aria-hidden="true" size={16} /> Modo simulado
          </h3>
          <p>
            Los análisis marcados como SIMULADO son datos de demostración y nunca resultados
            reales de IA.
          </p>
        </div>
        <span className="side-env">Entorno local · us-east-2 · sin conexión AWS todavía</span>
      </div>
    </aside>
  );
}
