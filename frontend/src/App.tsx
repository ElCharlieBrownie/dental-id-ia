import { useCallback, useState } from "react";
import { ConfirmDialog, type ConfirmRequest } from "./components/ConfirmDialog";
import { DisclaimerBanner } from "./components/DisclaimerBanner";
import { Header } from "./components/Header";
import { Sidebar, type ConsoleView } from "./components/Sidebar";
import { Toasts, type Toast, type ToastKind } from "./components/Toasts";
import { DemoRepository, type DemoState } from "./services/demoRepository";
import type { CaseSummary } from "./types";
import { CasesView } from "./views/CasesView";
import { ComparisonView } from "./views/ComparisonView";
import { DashboardView } from "./views/DashboardView";
import { RecordsView } from "./views/RecordsView";

const VIEW_HEADINGS: Record<ConsoleView, { title: string; context: string }> = {
  dashboard: {
    title: "Panel general",
    context: "Resumen DEMO local · datos SIMULADOS en este navegador",
  },
  cases: {
    title: "Casos",
    context: "Expedientes forenses odontológicos · sin datos personales reales",
  },
  records: {
    title: "Registros dentales",
    context: "Evidencias AM/PM (metadatos DEMO) · la carga real llega en T-05",
  },
  comparison: {
    title: "Comparación e informe",
    context: "Contraste determinista AM vs. PM para revisión del especialista",
  },
};

export function App() {
  const [repository] = useState(() => new DemoRepository());
  const [state, setState] = useState<DemoState>(() => repository.getState());
  const [view, setView] = useState<ConsoleView>("dashboard");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  const refresh = useCallback(() => {
    setState(repository.getState());
  }, [repository]);

  const notify = useCallback((kind: ToastKind, message: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 4200);
  }, []);

  const handleDeleteCase = useCallback(
    (caseFile: CaseSummary) => {
      setConfirmRequest({
        title: `Eliminar expediente DEMO ${caseFile.caseReference}?`,
        message:
          "Se eliminarán este expediente DEMO, sus personas AM y sus registros DEMO de este navegador. Es una operación local de demostración: no existe backend desplegado ni se borra ninguna evidencia real.",
        confirmLabel: "Eliminar DEMO",
        onConfirm: () => {
          try {
            repository.deleteCase(caseFile.caseId);
            refresh();
            notify("success", `Expediente DEMO eliminado: ${caseFile.caseReference}`);
          } catch (error) {
            notify(
              "error",
              error instanceof Error ? error.message : "No se pudo eliminar el expediente DEMO.",
            );
          }
        },
      });
    },
    [notify, refresh, repository],
  );

  const handleResetDemo = useCallback(() => {
    setConfirmRequest({
      title: "¿Restaurar los datos de demostración?",
      message:
        "Se reemplazarán los expedientes, personas y registros DEMO de este navegador por los datos ficticios iniciales. Los cambios locales actuales se perderán.",
      confirmLabel: "Restaurar DEMO",
      onConfirm: () => {
        repository.resetDemoData();
        refresh();
        notify("success", "Datos de demostración restaurados.");
      },
    });
  }, [notify, refresh, repository]);

  const heading = VIEW_HEADINGS[view];

  return (
    <div className="app-shell">
      <Sidebar view={view} onNavigate={setView} />

      <div className="main-column">
        <Header title={heading.title} context={heading.context} />

        <main className="content">
          <DisclaimerBanner />
          {view === "dashboard" && (
            <DashboardView
              state={state}
              onResetDemo={handleResetDemo}
              onNavigateCases={() => setView("cases")}
              onNavigateSection={setView}
            />
          )}
          {view === "cases" && (
            <CasesView
              state={state}
              repository={repository}
              refresh={refresh}
              notify={notify}
              onDeleteCase={handleDeleteCase}
            />
          )}
          {view === "records" && (
            <RecordsView
              state={state}
              repository={repository}
              refresh={refresh}
              notify={notify}
              onNavigateCases={() => setView("cases")}
            />
          )}
          {view === "comparison" && (
            <ComparisonView
              state={state}
              repository={repository}
              refresh={refresh}
              notify={notify}
              onNavigateCases={() => setView("cases")}
              onRequestConfirm={(request) => setConfirmRequest(request)}
            />
          )}
        </main>

        <footer className="app-footer">
          Dental ID AI es una herramienta de apoyo pericial: la IA describe características
          observables, la comparación es determinista y la decisión es siempre del especialista.
        </footer>
      </div>

      <Toasts toasts={toasts} />
      <ConfirmDialog request={confirmRequest} onCancel={() => setConfirmRequest(null)} />
    </div>
  );
}
