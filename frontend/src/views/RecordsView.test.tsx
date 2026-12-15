import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecordsView } from "./RecordsView";
import { seedDemoState } from "../services/demoRepository";
import type { DentalDataRepository } from "../services/dataRepository";

afterEach(cleanup);

describe("RecordsView AWS snapshot refresh", () => {
  it.each([
    [true, "SIMULADO"],
    [false, "BEDROCK"],
  ])("labels analysis origin as %s", (simulated, label) => {
    const state = seedDemoState();
    const record = state.records[0];
    const analysis = state.analyses.find((item) => item.recordId === record.recordId)!;
    state.analyses = [{ ...analysis, simulated }];
    render(
      <RecordsView
        state={state}
        mode="aws"
        repository={{} as DentalDataRepository}
        refresh={vi.fn(async () => undefined)}
        notify={vi.fn()}
        onNavigateCases={vi.fn()}
      />,
    );
    expect(screen.getByText(label)).toBeTruthy();
  });

  it("makes a preserved possibly-stale analysis explicit when its detail request failed", () => {
    const state = seedDemoState();
    const record = state.records[0];
    const analysis = state.analyses.find((item) => item.recordId === record.recordId)!;
    state.analyses = [{ ...analysis, possiblyStale: true }];
    state.detailErrors = [{ recordId: record.recordId, message: "API 503" }];
    render(
      <RecordsView
        state={state}
        mode="aws"
        repository={{} as DentalDataRepository}
        refresh={vi.fn(async () => undefined)}
        notify={vi.fn()}
        onNavigateCases={vi.fn()}
      />,
    );
    expect(screen.getByText(/posiblemente desactualizado/)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("API 503");
  });

  it("refreshes once after upload; repository operation does not refresh internally", async () => {
    const state = seedDemoState();
    const refresh = vi.fn(async () => undefined);
    const createRecordFromFile = vi.fn(async (input: { file: File; caseId: string; recordType: "ANTE_MORTEM" | "POST_MORTEM" }) => ({
      recordId: "new-record",
      caseId: input.caseId,
      recordType: input.recordType,
      status: "UPLOADED" as const,
      originalFileName: input.file.name,
      contentType: input.file.type,
      sizeBytes: input.file.size,
      createdAt: "now",
      updatedAt: "now",
    }));
    const repository = { createRecordFromFile } as unknown as DentalDataRepository;
    render(
      <RecordsView
        state={state}
        mode="aws"
        repository={repository}
        refresh={refresh}
        notify={vi.fn()}
        onNavigateCases={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText(/Tipo de registro/), {
      target: { value: "POST_MORTEM" },
    });
    fireEvent.change(screen.getByLabelText(/Archivo de imagen/), {
      target: { files: [new File(["img"], "pm.png", { type: "image/png" })] },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Asociar registro" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(createRecordFromFile).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
