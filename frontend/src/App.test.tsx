import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import {
  DEMO_STORAGE_KEY,
  DemoRepository,
  seedDemoState,
} from "./services/demoRepository";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterEach(() => {
  cleanup();
});

describe("Dental ID AI DEMO app (T-04)", () => {
  it("starts in API mode when VITE_APP_MODE=api is configured", async () => {
    vi.stubEnv("VITE_APP_MODE", "api");
    vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/Prod");
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ items: [] }),
    }) as Response));
    render(<App />);
    expect(await screen.findByText(/Backend AWS · us-east-2/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "AWS" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the AWS snapshot consistent under React StrictMode effect replay", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/Prod");
    window.localStorage.setItem("dental-id-ai:data-mode", "aws");
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ items: [] }),
    }) as Response);
    vi.stubGlobal("fetch", fetchMock);
    render(<StrictMode><App /></StrictMode>);
    expect(await screen.findByRole("heading", { name: "Panel general" })).toBeTruthy();
    expect(screen.getAllByText(/Backend AWS/).length).toBeGreaterThan(0);
    expect(screen.queryByText("No se pudieron cargar los datos AWS")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not let an AWS load complete into the DEMO mode after switching modes", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/Prod");
    window.localStorage.setItem("dental-id-ai:data-mode", "aws");
    let release!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { release = resolve; });
    vi.stubGlobal("fetch", vi.fn(async () => pending));
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "DEMO" }));
    expect(screen.getByText(/Entorno local · sin conexión AWS/)).toBeTruthy();
    release({
      ok: true,
      status: 200,
      json: async () => ({ items: [{
        caseId: "aws-case", caseReference: "AWS-STALE", status: "OPEN",
        createdAt: "now", updatedAt: "now",
      }] }),
    } as Response);
    expect(await screen.findByText(/Resumen DEMO local/)).toBeTruthy();
    expect(screen.queryByText("AWS-STALE")).toBeNull();
  });

  it("does not apply or notify a late AWS mutation after switching to DEMO", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/Prod");
    window.localStorage.setItem("dental-id-ai:data-mode", "aws");
    let finishCreate!: (response: Response) => void;
    let mutationSignal: AbortSignal | undefined;
    const createResponse = new Promise<Response>((resolve) => { finishCreate = resolve; });
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST" && String(input).endsWith("/cases")) {
        mutationSignal = init.signal as AbortSignal;
        return createResponse;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [] }),
      } as Response;
    }));
    render(<App />);
    await screen.findAllByText(/Backend AWS/);
    fireEvent.click(screen.getByRole("button", { name: "Casos" }));
    fireEvent.change(screen.getByLabelText(/Referencia interna/), {
      target: { value: "AWS-LATE-CASE" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Crear expediente" }));
    await vi.waitFor(() => expect(mutationSignal).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "DEMO" }));
    expect(mutationSignal?.aborted).toBe(false);
    finishCreate({
      ok: true,
      status: 201,
      json: async () => ({
        caseId: "aws-late", caseReference: "AWS-LATE-CASE", status: "OPEN",
        createdAt: "now", updatedAt: "now",
      }),
    } as Response);
    expect(await screen.findByText(/Resumen DEMO local/)).toBeTruthy();
    expect(screen.queryByText("AWS-LATE-CASE")).toBeNull();
    expect(screen.queryByText(/Expediente creado: AWS-LATE-CASE/)).toBeNull();
  });

  it("navigates between sections", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "Panel general" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Casos" }));
    expect(screen.getByRole("heading", { name: "Casos" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Registros dentales" }));
    expect(screen.getByRole("heading", { name: "Registros dentales" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Comparación e informe" }));
    expect(screen.getByRole("heading", { name: "Comparación e informe" })).toBeTruthy();
    expect(screen.getByText(/Ejecutar comparación DEMO/)).toBeTruthy();
  });

  it("creates a case from the form and shows it in the list with a toast", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Casos" }));

    const form = screen.getByRole("form", { name: "Crear expediente DEMO" });
    fireEvent.change(screen.getByLabelText(/Referencia interna/), {
      target: { value: "DEMO-NUEVO-001" },
    });
    fireEvent.submit(form);

    expect((await screen.findAllByText("DEMO-NUEVO-001")).length).toBeGreaterThan(0);
    expect(screen.getByText(/Expediente DEMO creado/)).toBeTruthy();
  });

  it("shows inline validation when the case reference is missing", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Casos" }));

    fireEvent.submit(screen.getByRole("form", { name: "Crear expediente DEMO" }));

    expect(screen.getByText("La referencia interna es obligatoria.")).toBeTruthy();
  });

  it("requires a person for AM records in the records form", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Registros dentales" }));

    const file = new File(["abc"], "demo-am.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText(/Archivo de imagen/), {
      target: { files: [file] },
    });
    // AM selected by default, person left empty on purpose.
    fireEvent.submit(screen.getByRole("form", { name: "Asociar registro DEMO" }));

    expect(
      (await screen.findAllByText(/Un registro AM debe asociarse a una persona AM/)).length,
    ).toBeGreaterThan(0);
  });

  it("uploads a local DEMO file with progress and registers its metadata", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Registros dentales" }));

    const file = new File(["abc"], "demo-subida.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText(/Archivo de imagen/), {
      target: { files: [file] },
    });
    fireEvent.change(screen.getByLabelText(/Persona ante mortem/), {
      target: { value: "demo-person-001" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Asociar registro DEMO" }));

    expect(await screen.findByText(/Registro local completado/)).toBeTruthy();
    expect(screen.getAllByText("demo-subida.png").length).toBeGreaterThan(0);
    expect(screen.getByText(/cargado en local/)).toBeTruthy();
  });

  it("runs the DEMO comparison for the seeded pair and shows justifications", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Comparación e informe" }));

    fireEvent.change(screen.getByLabelText(/Registro ante mortem/), {
      target: { value: "demo-rec-am-01" },
    });
    fireEvent.change(screen.getByLabelText(/Registro post mortem/), {
      target: { value: "demo-rec-pm-01" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Comparar registros DEMO" }));

    expect(
      (await screen.findAllByText(/no constituye una identificación/)).length,
    ).toBeGreaterThan(0);
    // The four T-07 categories are all represented by the seed pair.
    expect(screen.getAllByText("Concordante").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Discrepante").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Indeterminada").length).toBeGreaterThan(0);
    expect(screen.getAllByText("No evaluable").length).toBeGreaterThan(0);
    // FDI is always shown together with its anatomical name.
    expect(screen.getByText("16 — Primer molar superior derecho")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Ver detalle del diente 18" }));
    expect(
      screen.getAllByText(/Un análisis registra la pieza como presente/).length,
    ).toBeGreaterThan(0);
  });

  it("compares the seed pair even from legacy localStorage without analyses", async () => {
    const { analyses: _a, comparisons: _c, ...legacyState } = seedDemoState();
    window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(legacyState));

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Comparación e informe" }));
    fireEvent.change(screen.getByLabelText(/Registro ante mortem/), {
      target: { value: "demo-rec-am-01" },
    });
    fireEvent.change(screen.getByLabelText(/Registro post mortem/), {
      target: { value: "demo-rec-pm-01" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Comparar registros DEMO" }));

    expect(await screen.findAllByText("Discrepante")).toBeTruthy();
  });

  it("does not offer a record without ANALYZED status or COMPLETED analysis", async () => {
    render(<App />);
    // Create a PM DEMO record (no analysis attached) via the records form.
    fireEvent.click(screen.getByRole("button", { name: "Registros dentales" }));
    fireEvent.change(screen.getByLabelText(/Tipo de registro/), {
      target: { value: "POST_MORTEM" },
    });
    const file = new File(["xyz"], "demo-pm-nuevo.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText(/Archivo de imagen/), {
      target: { files: [file] },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Asociar registro DEMO" }));
    expect(await screen.findByText(/cargado en local/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Comparación e informe" }));
    const pmSelect = screen.getByLabelText(/Registro post mortem/) as HTMLSelectElement;
    const newPmOption = Array.from(pmSelect.options).find((o) =>
      o.textContent?.includes("demo-pm-nuevo.png"),
    );
    // T-10.2: only ANALYZED records with a COMPLETED analysis are offered, so
    // the freshly uploaded record (no analysis) is not selectable at all.
    expect(newPmOption).toBeUndefined();
    expect(pmSelect.querySelector('option[value="demo-rec-pm-01"]')).not.toBeNull();
  });

  it("does not offer records from another case in the comparison selects", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Comparación e informe" }));

    fireEvent.change(screen.getByLabelText(/Expediente \(DEMO\)/), {
      target: { value: "demo-case-002" },
    });
    const pmSelect = screen.getByLabelText(/Registro post mortem/) as HTMLSelectElement;
    expect(pmSelect.querySelector('option[value="demo-rec-pm-01"]')).toBeNull();
    const amSelect = screen.getByLabelText(/Registro ante mortem/) as HTMLSelectElement;
    expect(amSelect.querySelector('option[value="demo-rec-am-01"]')).toBeNull();
    // demo-rec-am-02 belongs to this case but is PROCESSING without a
    // COMPLETED analysis, so T-10.2 eligibility excludes it too.
    expect(amSelect.querySelector('option[value="demo-rec-am-02"]')).toBeNull();
    expect(
      screen.getAllByText("No hay evidencias analizadas disponibles para este expediente."),
    ).toHaveLength(2);
  });

  it("syncs odontogram selection with the table and filters (T-09.1)", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Comparación e informe" }));

    // Before running: neutral odontograms are visible with their legend.
    expect(screen.getByText("Ante mortem (AM)")).toBeTruthy();
    expect(screen.getByText("Post mortem (PM)")).toBeTruthy();
    expect(screen.getAllByText(/Sin comparación ejecutada/).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText(/Registro ante mortem/), {
      target: { value: "demo-rec-am-01" },
    });
    fireEvent.change(screen.getByLabelText(/Registro post mortem/), {
      target: { value: "demo-rec-pm-01" },
    });

    // Pre-run: selecting tooth 18 in the AM odontogram shows each
    // source's own findings side by side (AM absent vs PM present),
    // before any T-07 result exists.
    const tooth18Buttons = screen.getAllByRole("button", {
      name: /18 — Tercer molar superior derecho/,
    });
    expect(tooth18Buttons.length).toBe(2);
    fireEvent.click(tooth18Buttons[0]);
    expect(screen.getByText(/Detalle de la pieza 18 —/)).toBeTruthy();
    expect(screen.getByText(/Sin resultado de comparación todavía/)).toBeTruthy();

    fireEvent.submit(screen.getByRole("form", { name: "Comparar registros DEMO" }));
    expect(await screen.findAllByText("Discrepante")).toBeTruthy();

    // Filter to discrepant teeth only: tooth 11 rows disappear from the table.
    fireEvent.change(screen.getByLabelText(/Filtrar por resultado/), {
      target: { value: "DISCREPANT" },
    });
    expect(
      screen.queryByRole("button", { name: "Ver detalle del diente 11" }),
    ).toBeNull();

    // Clicking the dimmed tooth 11 in the odontogram clears filters and expands it.
    const tooth11Buttons = screen.getAllByRole("button", {
      name: /11 — Incisivo central superior derecho/,
    });
    expect(tooth11Buttons.length).toBe(2); // AM and PM panels
    fireEvent.click(tooth11Buttons[0]);
    expect(screen.getByLabelText(/Anotación para la pieza 11/)).toBeTruthy();
  });

  it("filters teeth, navigates details, saves annotations and downloads the PDF report", async () => {
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Comparación e informe" }));
    fireEvent.change(screen.getByLabelText(/Registro ante mortem/), {
      target: { value: "demo-rec-am-01" },
    });
    fireEvent.change(screen.getByLabelText(/Registro post mortem/), {
      target: { value: "demo-rec-pm-01" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Comparar registros DEMO" }));
    expect(await screen.findByText(/Descargar informe PDF \(DEMO\)/)).toBeTruthy();

    // FDI search filter
    fireEvent.change(screen.getByLabelText(/Buscar pieza FDI/), {
      target: { value: "36" },
    });
    expect(screen.getAllByText(/36 — Primer molar inferior izquierdo/).length).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: "Ver detalle del diente 18" }),
    ).toBeNull();
    fireEvent.change(screen.getByLabelText(/Buscar pieza FDI/), {
      target: { value: "" },
    });

    // Expand tooth 18, annotate it, then navigate to the next tooth.
    fireEvent.click(screen.getByRole("button", { name: "Ver detalle del diente 18" }));
    fireEvent.change(screen.getByLabelText(/Anotación para la pieza 18/), {
      target: { value: "Confirmar ausencia PM con el especialista" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Guardar anotación" }));
    expect(
      (await screen.findAllByText(/Confirmar ausencia PM con el especialista/)).length,
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Pieza siguiente" }));
    expect(
      screen.getAllByText(/24 — Primer premolar superior izquierdo/).length,
    ).toBeGreaterThan(0);

    // PDF download (mocked object URL in jsdom)
    const createObjectURL = vi.fn(() => "blob:mock-pdf");
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
    fireEvent.click(screen.getByRole("button", { name: /Descargar informe PDF \(DEMO\)/ }));
    expect(createObjectURL).toHaveBeenCalled();
    expect(anchorClick).toHaveBeenCalled();
    expect(await screen.findByText(/Informe PDF DEMO descargado/)).toBeTruthy();
  });

  it("clears the field error when the value becomes valid (aria-invalid)", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Casos" }));

    fireEvent.submit(screen.getByRole("form", { name: "Crear expediente DEMO" }));
    const referenceInput = screen.getByLabelText(/Referencia interna/);
    expect(await screen.findByText("La referencia interna es obligatoria.")).toBeTruthy();
    expect(referenceInput.getAttribute("aria-invalid")).toBe("true");

    fireEvent.change(referenceInput, { target: { value: "DEMO-OK-001" } });
    expect(screen.queryByText("La referencia interna es obligatoria.")).toBeNull();
    expect(referenceInput.getAttribute("aria-invalid")).toBeNull();
  });

  it("clears a stale create-form error after a successful person association", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Casos" }));

    // Leave a stale error on the create form…
    fireEvent.submit(screen.getByRole("form", { name: "Crear expediente DEMO" }));
    expect(await screen.findByText("La referencia interna es obligatoria.")).toBeTruthy();

    // …then succeed in the independent person form (default selected case).
    fireEvent.change(screen.getByLabelText(/Nueva referencia de persona AM/), {
      target: { value: "AM-DEMO-777" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Asociar persona AM" }));

    expect(await screen.findByText(/Persona AM DEMO asociada: AM-DEMO-777/)).toBeTruthy();
    expect(screen.queryByText("La referencia interna es obligatoria.")).toBeNull();
  });

  it("does not duplicate a submission on double submit while pending", async () => {
    let release!: (value: unknown) => void;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const spy = vi
      .spyOn(DemoRepository.prototype, "createCase")
      .mockImplementation((() => gate) as never);

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Casos" }));
    fireEvent.change(screen.getByLabelText(/Referencia interna/), {
      target: { value: "DEMO-DOBLE-001" },
    });
    const form = screen.getByRole("form", { name: "Crear expediente DEMO" });
    fireEvent.submit(form);
    fireEvent.submit(form);

    const submitButton = screen.getByRole("button", { name: /Crear expediente DEMO/ });
    expect((submitButton as HTMLButtonElement).disabled).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);

    release({
      caseId: "case-double",
      caseReference: "DEMO-DOBLE-001",
      status: "OPEN",
      createdAt: "2026-12-13T00:00:00.000Z",
      updatedAt: "2026-12-13T00:00:00.000Z",
    });
    expect(await screen.findByText(/Expediente DEMO creado: DEMO-DOBLE-001/)).toBeTruthy();
  });

  it("success toasts expire while error toasts persist until dismissed", async () => {
    vi.useFakeTimers();
    try {
      render(<App />);
      fireEvent.click(screen.getByRole("button", { name: "Casos" }));
      fireEvent.change(screen.getByLabelText(/Referencia interna/), {
        target: { value: "DEMO-TOAST-001" },
      });
      fireEvent.submit(screen.getByRole("form", { name: "Crear expediente DEMO" }));
      await vi.waitFor(() => {
        expect(screen.getByText(/Expediente DEMO creado: DEMO-TOAST-001/)).toBeTruthy();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(screen.queryByText(/Expediente DEMO creado: DEMO-TOAST-001/)).toBeNull();

      // Duplicate reference -> error toast that must NOT auto-dismiss.
      fireEvent.change(screen.getByLabelText(/Referencia interna/), {
        target: { value: "DEMO-TOAST-001" },
      });
      fireEvent.submit(screen.getByRole("form", { name: "Crear expediente DEMO" }));
      await vi.waitFor(() => {
        expect(screen.getAllByText(/Ya existe un expediente DEMO/).length).toBeGreaterThan(0);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10000);
      });
      expect(screen.getAllByText(/Ya existe un expediente DEMO/).length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears the file error when a valid file replaces an invalid one", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Registros dentales" }));

    fireEvent.change(screen.getByLabelText(/Archivo de imagen/), {
      target: { files: [new File(["x"], "animado.gif", { type: "image/gif" })] },
    });
    expect(await screen.findByText(/Formato no admitido/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Archivo de imagen/), {
      target: { files: [new File(["abc"], "demo.png", { type: "image/png" })] },
    });
    expect(screen.queryByText(/Formato no admitido/)).toBeNull();
  });

  it("AWS mode loads only API data and never shows localStorage DEMO cases", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/Prod");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const json = (body: unknown) =>
        ({
          ok: true,
          status: 200,
          json: async () => body,
        }) as Response;
      if (url.includes("/cases?limit=200")) {
        return json({
          items: [
            {
              caseId: "aws-case-1",
              caseReference: "AWS-CASO-001",
              status: "OPEN",
              createdAt: "2026-12-13T00:00:00.000Z",
              updatedAt: "2026-12-13T00:00:00.000Z",
            },
          ],
        });
      }
      if (url.endsWith("/persons")) return json({ items: [] });
      if (url.endsWith("/records")) return json({ items: [] });
      if (url.endsWith("/comparisons")) return json({ items: [] });
      return json({ items: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    expect(screen.getAllByText("DEMO-CASO-001").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "AWS" }));

    expect(await screen.findByText("AWS-CASO-001")).toBeTruthy();
    expect(screen.queryByText("DEMO-CASO-001")).toBeNull();
    expect(screen.getByText(/Backend AWS · us-east-2/)).toBeTruthy();
    expect(
      fetchMock.mock.calls.some(([input]) =>
        String(input).startsWith("https://api.example.test/Prod/cases"),
      ),
    ).toBe(true);
  });

  it("AWS mode without VITE_API_BASE_URL shows an honest error and no DEMO data", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "");
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "AWS" }));

    expect(await screen.findByText(/No se pudieron cargar los datos AWS/)).toBeTruthy();
    expect(screen.queryByText("DEMO-CASO-001")).toBeNull();
    expect(screen.getByText(/falta VITE_API_BASE_URL/)).toBeTruthy();
  });
});
