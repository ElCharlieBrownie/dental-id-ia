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
  mode: "demo" | "aws";
  onModeChange: (mode: "demo" | "aws") => void;
  apiConfigured?: boolean;
}

export function Sidebar({ view, onNavigate, mode, onModeChange, apiConfigured }: SidebarProps) {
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
        <div className="side-card" role="group" aria-label="Modo de datos">
          <h3>Modo de datos</h3>
          <div className="mode-toggle">
            <button
              type="button"
              className={mode === "demo" ? "mode-button active" : "mode-button"}
              aria-pressed={mode === "demo"}
              onClick={() => onModeChange("demo")}
            >
              DEMO
            </button>
            <button
              type="button"
              className={mode === "aws" ? "mode-button active" : "mode-button"}
              aria-pressed={mode === "aws"}
              onClick={() => onModeChange("aws")}
            >
              AWS
            </button>
          </div>
          <p>
            {mode === "demo"
              ? "Datos locales en este navegador (localStorage)."
              : "Backend desplegado en AWS (us-east-2, análisis mock SIMULADO)."}
          </p>
        </div>
        <div className="side-card">
          <h3>
            <FlaskConical aria-hidden="true" size={16} /> Modo simulado
          </h3>
          <p>
            Los análisis marcados como SIMULADO son datos de demostración y nunca resultados
            reales de IA.
          </p>
        </div>
        <span className="side-env">
          {mode === "demo"
            ? "Entorno local · sin conexión AWS"
            : apiConfigured
              ? "Backend AWS · us-east-2 · API configurada"
              : "Backend AWS · falta VITE_API_BASE_URL"}
        </span>
      </div>
    </aside>
  );
}
