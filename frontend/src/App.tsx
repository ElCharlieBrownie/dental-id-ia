import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog, type ConfirmRequest } from "./components/ConfirmDialog";
import { DisclaimerBanner } from "./components/DisclaimerBanner";
import { Header } from "./components/Header";
import { Sidebar, type ConsoleView } from "./components/Sidebar";
import { Toasts, type Toast, type ToastKind } from "./components/Toasts";
import { getApiBaseUrl } from "./services/api";
import {
  createDataRepository,
  getConfiguredMode,
  type DataMode,
  type DentalDataRepository,
} from "./services/dataRepository";
import type { DemoState } from "./services/demoRepository";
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

const MODE_STORAGE_KEY = "dental-id-ai:data-mode";

function initialMode(): DataMode {
  const configuredMode = getConfiguredMode();
  const explicitMode = import.meta.env.VITE_APP_MODE;
  if (explicitMode === "api" || explicitMode === "demo") return configuredMode;
  try {
    const saved = window.localStorage.getItem(MODE_STORAGE_KEY);
    return saved === "aws" || saved === "demo" ? saved : configuredMode;
  } catch {
    return configuredMode;
  }
}

export function App() {
  const [mode, setMode] = useState<DataMode>(() => initialMode());
  const [repository, setRepository] = useState<DentalDataRepository>(() =>
    createDataRepository(initialMode()),
  );
  const [state, setState] = useState<DemoState>(() => repository.getState());
  const [view, setView] = useState<ConsoleView>("dashboard");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const fullLoadController = useRef<AbortController | null>(null);
  const detailLoadController = useRef<AbortController | null>(null);
  const activeRepository = useRef(repository);

  const refresh = useCallback(async (detailsOnly = false) => {
    if (activeRepository.current !== repository) return;
    const controllerRef = detailsOnly ? detailLoadController : fullLoadController;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      await repository.load({ signal: controller.signal, detailsOnly });
      if (!controller.signal.aborted && activeRepository.current === repository) {
        setState(repository.getState());
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, [repository]);

  const loadWithFeedback = useCallback(async () => {
    if (activeRepository.current !== repository) return;
    fullLoadController.current?.abort();
    const controller = new AbortController();
    fullLoadController.current = controller;
    setLoading(true);
    setLoadError(null);
    try {
      await repository.load({ signal: controller.signal });
      if (!controller.signal.aborted && activeRepository.current === repository) {
        setState(repository.getState());
      }
    } catch (error) {
      if (
        controller.signal.aborted ||
        fullLoadController.current !== controller ||
        activeRepository.current !== repository
      ) return;
      setLoadError(
        error instanceof Error
          ? error.message
          : "No se pudieron cargar los datos del backend AWS.",
      );
    } finally {
      if (fullLoadController.current === controller) {
        fullLoadController.current = null;
        setLoading(false);
      }
    }
  }, [repository]);

  useEffect(() => {
    if (mode === "aws") {
      void loadWithFeedback();
    }
    return () => {
      fullLoadController.current?.abort();
      detailLoadController.current?.abort();
      fullLoadController.current = null;
      detailLoadController.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, repository]);

  const switchMode = useCallback((nextMode: DataMode) => {
    if (nextMode === mode) return;
    fullLoadController.current?.abort();
    detailLoadController.current?.abort();
    fullLoadController.current = null;
    detailLoadController.current = null;
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, nextMode);
    } catch {
      // preference simply will not persist
    }
    const nextRepository = createDataRepository(nextMode);
    activeRepository.current = nextRepository;
    setMode(nextMode);
    setRepository(nextRepository);
    setState(nextRepository.getState());
    setLoadError(null);
    setView("dashboard");
  }, [mode]);

  const notify = useCallback((kind: ToastKind, message: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, kind, message }]);
    // Success is temporary (~4.5 s); errors stay visible until dismissed
    // or corrected by the user (never auto-hidden).
    if (kind === "success") {
      setTimeout(() => {
        setToasts((current) => current.filter((toast) => toast.id !== id));
      }, 4500);
    }
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notifyForRepository = useCallback(
    (source: DentalDataRepository, kind: ToastKind, message: string) => {
      if (activeRepository.current === source) notify(kind, message);
    },
    [notify],
  );

  const handleDeleteCase = useCallback(
    (caseFile: CaseSummary) => {
      setConfirmRequest({
        title: `Eliminar expediente DEMO ${caseFile.caseReference}?`,
        message:
          "Se eliminarán este expediente DEMO, sus personas AM y sus registros DEMO de este navegador. Es una operación local de demostración: no existe backend desplegado ni se borra ninguna evidencia real.",
        confirmLabel: "Eliminar DEMO",
        onConfirm: () => {
          void (async () => {
            try {
              await repository.deleteCase(caseFile.caseId);
              await refresh();
              notify("success", `Expediente DEMO eliminado: ${caseFile.caseReference}`);
            } catch (error) {
              notify(
                "error",
                error instanceof Error ? error.message : "No se pudo eliminar el expediente DEMO.",
              );
            }
          })();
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
        void (async () => {
          await repository.resetDemoData();
          await refresh();
          notify("success", "Datos de demostración restaurados.");
        })();
      },
    });
  }, [notify, refresh, repository]);

  const heading = VIEW_HEADINGS[view];
  const awsContext =
    mode === "aws"
      ? "Backend AWS (us-east-2) · análisis mock SIMULADO"
      : heading.context;

  return (
    <div className="app-shell">
      <Sidebar
        view={view}
        onNavigate={setView}
        mode={mode}
        onModeChange={switchMode}
        apiConfigured={getApiBaseUrl().length > 0}
      />

      <div className="main-column">
        <Header title={heading.title} context={awsContext} mode={mode} />

        <main className="content">
          <DisclaimerBanner />

          {mode === "aws" && loading ? (
            <p className="demo-strip" role="status">
              Cargando datos del backend AWS…
            </p>
          ) : null}
          {mode === "aws" && loadError ? (
            <div className="card" role="alert">
              <h3>No se pudieron cargar los datos AWS</h3>
              <p className="muted">{loadError}</p>
              <p className="muted">
                Compruebe VITE_API_BASE_URL (.env) y que la API responde. Sus datos DEMO locales
                no se han mezclado con el backend.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void loadWithFeedback()}
              >
                Reintentar carga
              </button>
            </div>
          ) : null}
          {mode === "aws" && state.detailErrors?.length ? (
            <div className="card" role="status">
              <h3>Snapshot incompleto</h3>
              <p className="muted">
                No se pudieron consultar {state.detailErrors.length} detalle(s); los registros afectados
                no se ofrecen para comparación. Los listados se conservaron.
              </p>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void refresh(true).catch((error: unknown) => {
                  setLoadError(error instanceof Error ? error.message : "No se pudieron reintentar los detalles.");
                })}
              >
                Reintentar detalles
              </button>
            </div>
          ) : null}

          {view === "dashboard" && (
            <DashboardView
              state={state}
              mode={mode}
              onResetDemo={handleResetDemo}
              onNavigateCases={() => setView("cases")}
              onNavigateSection={setView}
            />
          )}
          {view === "cases" && (
            <CasesView
              state={state}
              mode={mode}
              repository={repository}
              refresh={refresh}
              notify={(kind, message) => notifyForRepository(repository, kind, message)}
              onDeleteCase={handleDeleteCase}
            />
          )}
          {view === "records" && (
            <RecordsView
              state={state}
              mode={mode}
              repository={repository}
              refresh={refresh}
              notify={(kind, message) => notifyForRepository(repository, kind, message)}
              onNavigateCases={() => setView("cases")}
            />
          )}
          {view === "comparison" && (
            <ComparisonView
              state={state}
              mode={mode}
              repository={repository}
              refresh={refresh}
              notify={(kind, message) => notifyForRepository(repository, kind, message)}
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

      <Toasts toasts={toasts} onDismiss={dismissToast} />
      <ConfirmDialog request={confirmRequest} onCancel={() => setConfirmRequest(null)} />
    </div>
  );
}
