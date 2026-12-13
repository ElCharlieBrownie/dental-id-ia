import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { DEMO_STORAGE_KEY, seedDemoState } from "./services/demoRepository";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("Dental ID AI DEMO app (T-04)", () => {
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

  it("creates a case from the form and shows it in the list with a toast", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Casos" }));

    const form = screen.getByRole("form", { name: "Crear expediente DEMO" });
    fireEvent.change(screen.getByLabelText(/Referencia interna/), {
      target: { value: "DEMO-NUEVO-001" },
    });
    fireEvent.submit(form);

    expect(screen.getAllByText("DEMO-NUEVO-001").length).toBeGreaterThan(0);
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

  it("rejects comparison when a record has no COMPLETED analysis", async () => {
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
    fireEvent.change(screen.getByLabelText(/Registro ante mortem/), {
      target: { value: "demo-rec-am-01" },
    });
    const pmSelect = screen.getByLabelText(/Registro post mortem/) as HTMLSelectElement;
    const newPmOption = Array.from(pmSelect.options).find((o) =>
      o.textContent?.includes("demo-pm-nuevo.png"),
    );
    expect(newPmOption).toBeDefined();
    fireEvent.change(pmSelect, { target: { value: newPmOption!.value } });
    fireEvent.submit(screen.getByRole("form", { name: "Comparar registros DEMO" }));

    expect(
      (await screen.findAllByText(/requieren un análisis COMPLETED DEMO/)).length,
    ).toBeGreaterThan(0);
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
    expect(amSelect.querySelector('option[value="demo-rec-am-02"]')).not.toBeNull();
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
});
