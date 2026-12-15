import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ComparisonView } from "./ComparisonView";
import type { DemoState } from "../services/demoRepository";
import type { DataMode, DentalDataRepository } from "../services/dataRepository";
import type { Analysis, CaseSummary, DentalRecord, RecordStatus, RecordType } from "../types";

const TIME = "2026-12-14T00:00:00.000Z";

afterEach(() => {
  cleanup();
});

function caseSummary(caseId: string): CaseSummary {
  return {
    caseId,
    caseReference: `CASO-${caseId}`,
    status: "OPEN",
    createdAt: TIME,
    updatedAt: TIME,
  };
}

function record(
  recordId: string,
  caseId: string,
  recordType: RecordType,
  status: RecordStatus,
  fileName = `${recordId}.png`,
): DentalRecord {
  return {
    recordId,
    caseId,
    recordType,
    status,
    originalFileName: fileName,
    contentType: "image/png",
    sizeBytes: 1000,
    createdAt: TIME,
    updatedAt: TIME,
  };
}

function completedAnalysis(recordId: string, caseId: string): Analysis {
  return {
    analysisId: `analysis-${recordId}`,
    recordId,
    caseId,
    status: "COMPLETED",
    simulated: true,
    imageQuality: { level: "GOOD", limitations: [] },
    findings: [],
    createdAt: TIME,
  };
}

function failedAnalysis(recordId: string, caseId: string): Analysis {
  return {
    ...completedAnalysis(recordId, caseId),
    analysisId: `analysis-failed-${recordId}`,
    status: "FAILED",
    errorCode: "FAILED_VALIDATION",
  };
}

function baseState(): DemoState {
  return {
    cases: [caseSummary("case-1"), caseSummary("case-2")],
    persons: [],
    records: [],
    analyses: [],
    comparisons: [],
    annotations: [],
  };
}

function renderView(
  state: DemoState,
  mode: DataMode = "aws",
  repositoryOverrides: Record<string, unknown> = {},
  refresh = vi.fn(async () => undefined),
) {
  const repository = {
    createComparison: vi.fn(),
    addAnnotation: vi.fn(),
    ...repositoryOverrides,
  } as unknown as DentalDataRepository;
  const rendered = render(
    <ComparisonView
      state={state}
      mode={mode}
      repository={repository}
      refresh={refresh}
      notify={vi.fn()}
      onNavigateCases={vi.fn()}
      onRequestConfirm={vi.fn()}
    />,
  );
  return { ...rendered, repository, refresh };
}

function option(select: HTMLElement, value: string): HTMLOptionElement | null {
  return select.querySelector<HTMLOptionElement>(`option[value="${value}"]`);
}

describe("ComparisonView eligibility filters (T-10.2)", () => {
  it("only offers ANALYZED records with a COMPLETED analysis from the selected case", () => {
    const state = baseState();
    const statuses: RecordStatus[] = [
      "PENDING_UPLOAD",
      "UPLOADED",
      "PROCESSING",
      "FAILED",
      "NOT_ASSESSABLE",
      "ANALYZED",
    ];
    for (const status of statuses) {
      state.records.push(record(`am-${status}`, "case-1", "ANTE_MORTEM", status));
      state.analyses.push(completedAnalysis(`am-${status}`, "case-1"));
    }
    // ANALYZED but its only analysis FAILED: not valid.
    state.records.push(record("am-analyzed-failed", "case-1", "ANTE_MORTEM", "ANALYZED"));
    state.analyses.push(failedAnalysis("am-analyzed-failed", "case-1"));
    // ANALYZED + COMPLETED but belongs to another case.
    state.records.push(record("am-other-case", "case-2", "ANTE_MORTEM", "ANALYZED"));
    state.analyses.push(completedAnalysis("am-other-case", "case-2"));

    renderView(state);
    const amSelect = screen.getByLabelText(/Registro ante mortem \(AWS\)/);
    for (const status of statuses) {
      if (status === "ANALYZED") {
        expect(option(amSelect, `am-${status}`)).toBeTruthy();
      } else {
        expect(option(amSelect, `am-${status}`)).toBeNull();
      }
    }
    expect(option(amSelect, "am-analyzed-failed")).toBeNull();
    expect(option(amSelect, "am-other-case")).toBeNull();
  });

  it("shows the exact contextual message and a disabled AWS button when nothing is eligible", () => {
    const state = baseState();
    state.records.push(record("am-pending", "case-1", "ANTE_MORTEM", "PENDING_UPLOAD"));
    state.analyses.push(completedAnalysis("am-pending", "case-1"));

    renderView(state, "aws");
    expect(
      screen.getAllByText("No hay evidencias analizadas disponibles para este expediente."),
    ).toHaveLength(2);
    const button = screen.getByRole("button", { name: /Ejecutar comparación AWS/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("enables the button only with an eligible AM/PM pair selected", () => {
    const state = baseState();
    state.records.push(record("am-ok", "case-1", "ANTE_MORTEM", "ANALYZED", "am-ok.png"));
    state.records.push(record("pm-ok", "case-1", "POST_MORTEM", "ANALYZED", "pm-ok.png"));
    state.analyses.push(
      completedAnalysis("am-ok", "case-1"),
      completedAnalysis("pm-ok", "case-1"),
    );

    renderView(state, "aws");
    const button = screen.getByRole("button", { name: /Ejecutar comparación AWS/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/Registro ante mortem \(AWS\)/), {
      target: { value: "am-ok" },
    });
    expect((button as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/Registro post mortem \(AWS\)/), {
      target: { value: "pm-ok" },
    });
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("clears selections when the case changes", () => {
    const state = baseState();
    state.records.push(record("am-1", "case-1", "ANTE_MORTEM", "ANALYZED"));
    state.records.push(record("am-2", "case-2", "ANTE_MORTEM", "ANALYZED"));
    state.analyses.push(
      completedAnalysis("am-1", "case-1"),
      completedAnalysis("am-2", "case-2"),
    );

    renderView(state);
    const amSelect = screen.getByLabelText(/Registro ante mortem \(AWS\)/) as HTMLSelectElement;
    fireEvent.change(amSelect, { target: { value: "am-1" } });
    expect(amSelect.value).toBe("am-1");

    fireEvent.change(screen.getByLabelText(/Expediente \(AWS\)/), {
      target: { value: "case-2" },
    });
    expect(amSelect.value).toBe("");
    expect(option(amSelect, "am-2")).toBeTruthy();
    expect(option(amSelect, "am-1")).toBeNull();
  });

  it("clears a selection whose record stops being eligible after a refresh", () => {
    const state = baseState();
    state.records.push(record("am-1", "case-1", "ANTE_MORTEM", "ANALYZED"));
    state.analyses.push(completedAnalysis("am-1", "case-1"));

    const view = renderView(state);
    const amSelect = screen.getByLabelText(/Registro ante mortem \(AWS\)/) as HTMLSelectElement;
    fireEvent.change(amSelect, { target: { value: "am-1" } });
    expect(amSelect.value).toBe("am-1");

    const refreshed = baseState();
    refreshed.records.push(record("am-1", "case-1", "ANTE_MORTEM", "FAILED"));
    refreshed.analyses.push(completedAnalysis("am-1", "case-1"));
    view.rerender(
      <ComparisonView
        state={refreshed}
        mode="aws"
        repository={{ createComparison: vi.fn(), addAnnotation: vi.fn() } as unknown as DentalDataRepository}
        refresh={vi.fn(async () => undefined)}
        notify={vi.fn()}
        onNavigateCases={vi.fn()}
        onRequestConfirm={vi.fn()}
      />,
    );

    expect(amSelect.value).toBe("");
    expect(option(amSelect, "am-1")).toBeNull();
  });

  it("refreshes exactly once after a successful AWS comparison", async () => {
    const state = baseState();
    state.records.push(
      record("am-ok", "case-1", "ANTE_MORTEM", "ANALYZED"),
      record("pm-ok", "case-1", "POST_MORTEM", "ANALYZED"),
    );
    state.analyses.push(
      completedAnalysis("am-ok", "case-1"),
      completedAnalysis("pm-ok", "case-1"),
    );
    const refresh = vi.fn(async () => undefined);
    const createComparison = vi.fn(async () => ({
      comparisonId: "cmp-1", caseId: "case-1", anteMortemRecordId: "am-ok",
      postMortemRecordId: "pm-ok", engineVersion: "v1",
      counts: { concordant: 0, discrepant: 0, indeterminate: 0, notAssessable: 0 },
      toothResults: [], createdAt: TIME,
    }));
    renderView(state, "aws", { createComparison }, refresh);
    fireEvent.change(screen.getByLabelText(/Registro ante mortem \(AWS\)/), {
      target: { value: "am-ok" },
    });
    fireEvent.change(screen.getByLabelText(/Registro post mortem \(AWS\)/), {
      target: { value: "pm-ok" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Comparar registros" }));
    await waitFor(() => expect(createComparison).toHaveBeenCalledTimes(1));
    expect(createComparison).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
