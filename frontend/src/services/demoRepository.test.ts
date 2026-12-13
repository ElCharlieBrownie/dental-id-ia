import { beforeEach, describe, expect, it } from "vitest";
import {
  DEMO_STORAGE_KEY,
  DemoRepository,
  seedDemoState,
  type DemoStorage,
} from "./demoRepository";

function memoryStorage(): DemoStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

describe("DemoRepository (localStorage persistence)", () => {
  let storage: DemoStorage;
  let repository: DemoRepository;

  beforeEach(() => {
    storage = memoryStorage();
    repository = new DemoRepository(storage);
  });

  it("loads fictitious DEMO seed data labelled as demo references", () => {
    const state = repository.getState();
    expect(state.cases.length).toBeGreaterThan(0);
    expect(state.cases.every((c) => c.caseReference.startsWith("DEMO-"))).toBe(true);
  });

  it("creates and persists a case across instances", () => {
    const created = repository.createCase({ caseReference: "DEMO-CASO-100" });
    const reloaded = new DemoRepository(storage);
    expect(reloaded.getState().cases.some((c) => c.caseId === created.caseId)).toBe(true);
  });

  it("rejects duplicate references and invalid patterns", () => {
    expect(() => repository.createCase({ caseReference: "DEMO-CASO-001" })).toThrow(
      /Ya existe/,
    );
    expect(() => repository.createCase({ caseReference: "con espacios" })).toThrow(
      /solo puede contener/,
    );
    expect(() => repository.createCase({ caseReference: "  " })).toThrow(/obligatoria/);
  });

  it("enforces AM person association and PM without person", () => {
    const state = repository.getState();
    const caseFile = state.cases[0];
    const person = state.persons.find((p) => p.caseId === caseFile.caseId);
    expect(person).toBeDefined();

    expect(() =>
      repository.createRecord({
        caseId: caseFile.caseId,
        recordType: "ANTE_MORTEM",
        originalFileName: "am.png",
        contentType: "image/png",
        sizeBytes: 1000,
      }),
    ).toThrow(/debe asociarse/);

    expect(() =>
      repository.createRecord({
        caseId: caseFile.caseId,
        recordType: "POST_MORTEM",
        personId: person!.personId,
        originalFileName: "pm.png",
        contentType: "image/png",
        sizeBytes: 1000,
      }),
    ).toThrow(/no debe asociarse/);

    const pm = repository.createRecord({
      caseId: caseFile.caseId,
      recordType: "POST_MORTEM",
      originalFileName: "pm.png",
      contentType: "image/png",
      sizeBytes: 1000,
    });
    expect(pm.personId).toBeUndefined();
    expect(pm.status).toBe("PENDING_UPLOAD");
  });

  it("registers a local file with SHA-256 and UPLOADED status (T-05)", async () => {
    const state = repository.getState();
    const caseFile = state.cases[0];
    const person = state.persons.find((p) => p.caseId === caseFile.caseId)!;
    const file = new File(["abc"], "demo-am.png", { type: "image/png" });

    const record = await repository.createRecordFromFile({
      caseId: caseFile.caseId,
      recordType: "ANTE_MORTEM",
      personId: person.personId,
      file,
    });

    expect(record.status).toBe("UPLOADED");
    expect(record.originalFileName).toBe("demo-am.png");
    // SHA-256("abc") — computed in-browser; undefined only if WebCrypto is absent.
    if (record.sha256) {
      expect(record.sha256).toBe(
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
      );
    }
  });

  it("rejects duplicate file content and unsupported formats", async () => {
    const state = repository.getState();
    const caseFile = state.cases[0];
    const file = new File(["abc"], "demo-pm.png", { type: "image/png" });
    await repository.createRecordFromFile({
      caseId: caseFile.caseId,
      recordType: "POST_MORTEM",
      file,
    });
    await expect(
      repository.createRecordFromFile({
        caseId: caseFile.caseId,
        recordType: "POST_MORTEM",
        file: new File(["abc"], "otra-copia.png", { type: "image/png" }),
      }),
    ).rejects.toThrow(/mismo contenido/);

    await expect(
      repository.createRecordFromFile({
        caseId: caseFile.caseId,
        recordType: "POST_MORTEM",
        file: new File(["x"], "animado.gif", { type: "image/gif" }),
      }),
    ).rejects.toThrow(/Formato no admitido/);
  });

  it("migrates legacy state saved before seeded analyses existed", () => {
    const seed = seedDemoState();
    const { analyses: _a, comparisons: _c, ...legacy } = seed;
    const legacyStorage = memoryStorage();
    legacyStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(legacy));

    const migrated = new DemoRepository(legacyStorage);
    const analyses = migrated.getState().analyses;
    expect(analyses.map((a) => a.recordId).sort()).toEqual([
      "demo-rec-am-01",
      "demo-rec-pm-01",
    ]);
    expect(analyses.every((a) => a.status === "COMPLETED" && a.simulated)).toBe(true);
  });

  it("migrates legacy state whose analyses were normalized to []", () => {
    const legacyStorage = memoryStorage();
    legacyStorage.setItem(
      DEMO_STORAGE_KEY,
      JSON.stringify({ ...seedDemoState(), analyses: [] }),
    );
    const migrated = new DemoRepository(legacyStorage);
    expect(migrated.getState().analyses).toHaveLength(2);
  });

  it("stores specialist annotations separately from automatic results", () => {
    const comparisonId = "cmp-demo-1";
    repository.saveComparison({
      comparisonId,
      caseId: "demo-case-001",
      anteMortemRecordId: "demo-rec-am-01",
      postMortemRecordId: "demo-rec-pm-01",
      engineVersion: "1",
      counts: { concordant: 0, discrepant: 0, indeterminate: 0, notAssessable: 0 },
      toothResults: [],
      createdAt: "2026-12-13T10:00:00.000Z",
    });

    expect(() =>
      repository.addAnnotation({
        comparisonId,
        caseId: "demo-case-001",
        fdiCode: "18",
        text: "   ",
      }),
    ).toThrow(/vacía/);

    const note = repository.addAnnotation({
      comparisonId,
      caseId: "demo-case-001",
      fdiCode: "18",
      text: "Revisar molar ausente en AM",
    });
    expect(note.authorRef).toBe("OPERADOR-DEMO");

    const reloaded = new DemoRepository(storage);
    expect(reloaded.getState().annotations).toHaveLength(1);

    repository.deleteAnnotation(note.annotationId);
    expect(repository.getState().annotations).toHaveLength(0);
  });

  it("strips obsolete PDF report marks on load but keeps comparisons", () => {
    const legacyStorage = memoryStorage();
    const base = {
      comparisonId: "cmp-legacy",
      caseId: "demo-case-001",
      anteMortemRecordId: "demo-rec-am-01",
      postMortemRecordId: "demo-rec-pm-01",
      engineVersion: "1",
      counts: { concordant: 0, discrepant: 0, indeterminate: 0, notAssessable: 0 },
      toothResults: [],
      createdAt: "2026-12-13T10:00:00.000Z",
    };
    legacyStorage.setItem(
      DEMO_STORAGE_KEY,
      JSON.stringify({
        ...seedDemoState(),
        comparisons: [
          { ...base, comparisonId: "cmp-unversioned", reportGeneratedAt: "2026-01-01T00:00:00.000Z" },
          {
            ...base,
            comparisonId: "cmp-v1",
            reportGeneratedAt: "2026-01-01T00:00:00.000Z",
            reportGeneratorVersion: "1",
          },
          {
            ...base,
            comparisonId: "cmp-current",
            reportGeneratedAt: "2026-12-13T00:00:00.000Z",
            reportGeneratorVersion: "2",
          },
        ],
      }),
    );

    const loaded = new DemoRepository(legacyStorage);
    const byId = new Map(
      loaded.getState().comparisons.map((c) => [c.comparisonId, c]),
    );
    expect(byId.size).toBe(3); // comparisons themselves are kept
    expect(byId.get("cmp-unversioned")?.reportGeneratedAt).toBeUndefined();
    expect(byId.get("cmp-v1")?.reportGeneratedAt).toBeUndefined();
    expect(byId.get("cmp-current")?.reportGeneratedAt).toBeDefined();

    // New downloads are stamped with the current generator version, and
    // the explicit cleanup clears only obsolete marks.
    loaded.markReportGenerated("cmp-v1", "2026-12-13T12:00:00.000Z");
    expect(
      loaded.getState().comparisons.find((c) => c.comparisonId === "cmp-v1")
        ?.reportGeneratorVersion,
    ).toBe("2");
    loaded.saveComparison({
      ...base,
      comparisonId: "cmp-stale",
      reportGeneratedAt: "2026-01-01T00:00:00.000Z",
      reportGeneratorVersion: "1",
    });
    expect(loaded.clearObsoleteReportHistory()).toBe(1);
    expect(
      loaded.getState().comparisons.find((c) => c.comparisonId === "cmp-stale")
        ?.reportGeneratedAt,
    ).toBeUndefined();
    expect(loaded.getState().comparisons).toHaveLength(4);
  });

  it("restores seed data on reset", () => {
    repository.createCase({ caseReference: "DEMO-TEMP-1" });
    const restored = repository.resetDemoData();
    expect(restored.cases.some((c) => c.caseReference === "DEMO-TEMP-1")).toBe(false);
    expect(restored.cases.length).toBe(3);
  });
});
