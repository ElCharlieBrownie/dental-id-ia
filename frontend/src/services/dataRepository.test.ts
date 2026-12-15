import { describe, expect, it, vi } from "vitest";
import { ApiDataRepository, DemoDataRepository, getConfiguredMode } from "./dataRepository";
import { DemoRepository } from "./demoRepository";

const BASE = "https://api.example.test/Prod";

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function responseWithHeaders(status: number, body: unknown, headers: Record<string, string>): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    json: async () => body,
  } as Response;
}

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

describe("DemoDataRepository", () => {
  it("creates the seeded comparison with the four categories", async () => {
    const repo = new DemoDataRepository(new DemoRepository(new MemoryStorage()));
    const comparison = await repo.createComparison(
      "demo-case-001",
      "demo-rec-am-01",
      "demo-rec-pm-01",
    );
    const byFdi = new Map(comparison.toothResults.map((t) => [t.fdiCode, t.status]));
    expect(byFdi.get("11")).toBe("CONCORDANT");
    expect(byFdi.get("16")).toBe("DISCREPANT");
    expect(byFdi.get("36")).toBe("NOT_ASSESSABLE");
    expect(byFdi.get("46")).toBe("INDETERMINATE");
    expect(repo.getState().comparisons).toHaveLength(1);
  });

  it("rejects comparison with records outside the selected case", async () => {
    const repo = new DemoDataRepository(new DemoRepository(new MemoryStorage()));
    await expect(
      repo.createComparison("demo-case-001", "demo-rec-am-01", "demo-rec-am-02"),
    ).rejects.toThrow(/no pertenecen al expediente DEMO/);
  });
});

describe("mode selection", () => {
  it("defaults to DEMO and maps VITE_APP_MODE=api to the API repository mode", () => {
    vi.stubEnv("VITE_APP_MODE", "");
    expect(getConfiguredMode()).toBe("demo");
    vi.stubEnv("VITE_APP_MODE", "api");
    expect(getConfiguredMode()).toBe("aws");
    vi.unstubAllEnvs();
  });
});

describe("ApiDataRepository (mocked fetch)", () => {
  it("lists, creates, reads and updates cases and associates AM persons via API", async () => {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ method: init?.method ?? "GET", url, body: init?.body as string | undefined });
      if (url.endsWith("/cases?limit=200")) return jsonResponse(200, { items: [] });
      if (url.endsWith("/cases") && init?.method === "POST") return jsonResponse(201, {
        caseId: "case-1", caseReference: "CASE-1", status: "OPEN", createdAt: "now", updatedAt: "now",
      });
      if (url.endsWith("/cases/case-1") && init?.method === "GET") return jsonResponse(200, {
        caseId: "case-1", caseReference: "CASE-1", description: "updated", status: "OPEN",
        createdAt: "now", updatedAt: "now",
      });
      if (url.endsWith("/cases/case-1") && init?.method === "PATCH") return jsonResponse(200, {
        caseId: "case-1", caseReference: "CASE-1", description: "updated", status: "OPEN",
        createdAt: "now", updatedAt: "now",
      });
      if (url.endsWith("/cases/case-1/persons")) return jsonResponse(201, {
        personId: "person-1", caseId: "case-1", displayReference: "AM-1", status: "ACTIVE",
        createdAt: "now", updatedAt: "now",
      });
      return jsonResponse(404, {});
    }) as typeof fetch;
    const repo = new ApiDataRepository(BASE, fetchFn);
    await repo.load();
    await repo.createCase({ caseReference: "CASE-1" });
    expect((await repo.getCase("case-1")).caseId).toBe("case-1");
    await repo.updateCase("case-1", { description: "updated" });
    expect((await repo.createPerson("case-1", "AM-1")).displayReference).toBe("AM-1");
    expect(calls.map(({ method, url }) => `${method} ${url.replace(BASE, "")}`)).toEqual(
      expect.arrayContaining([
        "GET /cases?limit=200",
        "POST /cases",
        "GET /cases/case-1",
        "PATCH /cases/case-1",
        "POST /cases/case-1/persons",
      ]),
    );
  });

  it("loads cases/persons/records/analyses/comparisons from the real routes", async () => {
    const calls: Array<[string, string]> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push([method, url]);
      if (url === `${BASE}/cases?limit=200`) {
        return jsonResponse(200, {
          items: [
            {
              caseId: "case-aws-1",
              caseReference: "T10-1",
              status: "OPEN",
              createdAt: "2026-12-13T00:00:00.000Z",
              updatedAt: "2026-12-13T00:00:00.000Z",
            },
          ],
        });
      }
      if (url.endsWith("/persons")) return jsonResponse(200, { items: [] });
      if (url.endsWith("/records")) {
        return jsonResponse(200, {
          items: [
            {
              recordId: "rec-1",
              caseId: "case-aws-1",
              recordType: "ANTE_MORTEM",
              status: "ANALYZED",
              originalFileName: "am.png",
              contentType: "image/png",
              sizeBytes: 10,
              createdAt: "2026-12-13T00:00:00.000Z",
              updatedAt: "2026-12-13T00:00:00.000Z",
            },
          ],
        });
      }
      if (url.endsWith("/comparisons")) return jsonResponse(200, { items: [] });
      if (url.includes("/records/rec-1")) {
        return jsonResponse(200, {
          recordId: "rec-1",
          caseId: "case-aws-1",
          recordType: "ANTE_MORTEM",
          status: "ANALYZED",
          originalFileName: "am.png",
          contentType: "image/png",
          sizeBytes: 10,
          createdAt: "2026-12-13T00:00:00.000Z",
          updatedAt: "2026-12-13T00:00:00.000Z",
          latestAnalysis: {
            analysisId: "ana-1",
            recordId: "rec-1",
            caseId: "case-aws-1",
            status: "COMPLETED",
            simulated: true,
            modelId: "mock-synthetic-demo",
            promptVersion: "mock-v1",
            imageQuality: { level: "LIMITED", limitations: [] },
            findings: [],
            createdAt: "2026-12-13T00:00:00.000Z",
          },
        });
      }
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Ruta no encontrada." } });
    }) as typeof fetch;

    const repo = new ApiDataRepository(BASE, fetchFn, { maxRetries: 0 });
    const state = await repo.load();
    expect(state.cases).toHaveLength(1);
    expect(state.records).toHaveLength(1);
    expect(state.analyses).toHaveLength(1);
    expect(state.analyses[0].simulated).toBe(true);
  });

  it("uploads via presign -> PUT -> confirm sequence", async () => {
    const seen: Array<{ method: string; url: string; body?: unknown }> = [];
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      seen.push({ method, url, body: init?.body });
      if (method === "POST" && url.endsWith("/records/presign")) {
        return jsonResponse(201, {
          recordId: "rec-new",
          uploadUrl: "https://bucket.s3.us-east-2.amazonaws.com/cases/c/records/rec-new/original/am.png?sig=x",
          s3Key: "cases/c/records/rec-new/original/am.png",
          expiresInSeconds: 900,
          expiresAt: "2026-12-13T00:15:00.000Z",
        });
      }
      if (method === "PUT") return jsonResponse(200, {});
      if (method === "POST" && url.endsWith("/records/rec-new/confirm")) {
        return jsonResponse(200, {
          recordId: "rec-new",
          caseId: "case-aws-1",
          recordType: "ANTE_MORTEM",
          personId: "person-1",
          status: "UPLOADED",
          originalFileName: "am.png",
          contentType: "image/png",
          sizeBytes: 3,
          sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
          createdAt: "2026-12-13T00:00:00.000Z",
          updatedAt: "2026-12-13T00:00:00.000Z",
        });
      }
      if (method === "GET" && url.includes("/cases?limit=")) return jsonResponse(200, { items: [] });
      if (method === "GET" && url.endsWith("/persons")) return jsonResponse(200, { items: [] });
      if (method === "GET" && url.endsWith("/records")) return jsonResponse(200, { items: [] });
      if (method === "GET" && url.endsWith("/comparisons")) return jsonResponse(200, { items: [] });
      return jsonResponse(404, { error: { code: "NOT_FOUND", message: "Ruta no encontrada." } });
    }) as typeof fetch;

    const repo = new ApiDataRepository(BASE, fetchFn);
    const file = new File(["abc"], "am.png", { type: "image/png" });
    const record = await repo.createRecordFromFile({
      caseId: "case-aws-1",
      recordType: "ANTE_MORTEM",
      personId: "person-1",
      file,
    });
    expect(record.status).toBe("UPLOADED");
    expect(seen.map((s) => s.method)).toEqual(
      expect.arrayContaining(["POST", "PUT", "POST"]),
    );
    const put = seen.find((s) => s.method === "PUT");
    expect(put?.url).toContain("s3.us-east-2.amazonaws.com");
    expect(seen.filter((request) => request.method === "GET")).toHaveLength(0);
  });

  it("polls asynchronous analysis detail until COMPLETED and preserves SIMULADO provenance", async () => {
    const calls: string[] = [];
    const analysis = {
      analysisId: "ana-1", recordId: "rec-1", caseId: "case-1", status: "COMPLETED",
      simulated: true, modelId: "mock-synthetic-demo", promptVersion: "mock-v1",
      imageQuality: { level: "LIMITED", limitations: [] }, findings: [], createdAt: "now",
    };
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/analyze")) return jsonResponse(202, { analysisId: "ana-1", status: "PROCESSING" });
      if (url.endsWith("/records/rec-1")) return jsonResponse(200, {
        recordId: "rec-1", caseId: "case-1", recordType: "ANTE_MORTEM", status: "ANALYZED",
        originalFileName: "am.png", contentType: "image/png", sizeBytes: 1,
        createdAt: "now", updatedAt: "now", latestAnalysis: analysis,
      });
      return jsonResponse(404, {});
    }) as typeof fetch;
    const repo = new ApiDataRepository(BASE, fetchFn);
    const result = await repo.analyzeRecord("case-1", "rec-1");
    expect(result).toMatchObject({ status: "COMPLETED", simulated: true, modelId: "mock-synthetic-demo" });
    expect(calls).toEqual([
      "POST https://api.example.test/Prod/cases/case-1/records/rec-1/analyze",
      "GET https://api.example.test/Prod/cases/case-1/records/rec-1",
    ]);
  });

  it("creates and fetches persisted backend comparisons without a local mirror", async () => {
    const comparison = {
      comparisonId: "cmp-1", caseId: "case-1", anteMortemRecordId: "am", postMortemRecordId: "pm",
      amAnalysisId: "ana-am", pmAnalysisId: "ana-pm", engineVersion: "v1",
      counts: { concordant: 1, discrepant: 2, indeterminate: 0, notAssessable: 0 },
      characteristicCounts: { concordant: 1, discordant: 2, indeterminate: 0, notComparable: 0 },
      toothResults: [], createdAt: "now",
    };
    const calls: string[] = [];
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method ?? "GET"} ${url}`);
      return jsonResponse(init?.method === "POST" ? 201 : 200, comparison);
    }) as typeof fetch;
    const repo = new ApiDataRepository(BASE, fetchFn);
    await repo.createComparison("case-1", "am", "pm");
    expect(await repo.getComparison("case-1", "cmp-1")).toMatchObject(comparison);
    expect(calls).toEqual([
      "POST https://api.example.test/Prod/cases/case-1/comparisons",
      "GET https://api.example.test/Prod/cases/case-1/comparisons/cmp-1",
      "GET https://api.example.test/Prod/cases/case-1/comparisons/cmp-1",
    ]);
  });

  it("reports CORS/network and S3 URL expiry without exposing the signed URL or creating a second presign", async () => {
    const calls: Array<{ input: string; method: string }> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ input: String(input), method: init?.method ?? "GET" });
      if (init?.method === "POST") return jsonResponse(201, {
        recordId: "pending-1", uploadUrl: "https://signed.invalid?secret=hidden", s3Key: "k",
        expiresInSeconds: 1, expiresAt: "now",
      });
      return jsonResponse(403, {});
    }) as unknown as typeof fetch;
    const repo = new ApiDataRepository(BASE, fetchFn);
    const input = { caseId: "c1", recordType: "POST_MORTEM" as const, file: new File(["x"], "pm.png", { type: "image/png" }) };
    await expect(repo.createRecordFromFile(input)).rejects.toThrow(/URL de subida pudo expirar/);
    await expect(repo.createRecordFromFile(input)).rejects.toThrow(/no ofrece renovación/);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(calls[0].input).toContain("/records/presign");
    expect(calls[0].input).not.toContain("signed.invalid");

    const corsRepo = new ApiDataRepository(BASE, (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch);
    await expect(corsRepo.load()).rejects.toThrow(/red o CORS/);
  });

  it("surfaces server error envelopes as ApiClientError messages", async () => {
    const fetchFn = (async () =>
      jsonResponse(500, {
        error: { code: "INTERNAL_ERROR", message: "Error interno del servidor." },
      })) as typeof fetch;
    const repo = new ApiDataRepository(BASE, fetchFn);
    await expect(repo.load()).rejects.toThrow("Error interno del servidor.");
  });

  it("rejects annotation operations in AWS mode", async () => {
    const repo = new ApiDataRepository(BASE, (async () =>
      jsonResponse(200, {})) as typeof fetch);
    await expect(
      repo.addAnnotation({
        comparisonId: "c1",
        caseId: "case-1",
        fdiCode: "18",
        text: "nota",
      }),
    ).rejects.toThrow(/solo están disponibles en modo DEMO/);
    expect(vi).toBeDefined();
  });

  it("deduplicates identical concurrent loads", async () => {
    let release!: (response: Response) => void;
    const first = new Promise<Response>((resolve) => { release = resolve; });
    const fetchFn = vi.fn(async () => first) as unknown as typeof fetch;
    const repo = new ApiDataRepository(BASE, fetchFn);
    const a = repo.load();
    const b = repo.load();
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
    release(jsonResponse(200, { items: [] }));
    await expect(Promise.all([a, b])).resolves.toHaveLength(2);
  });

  it("keeps a deduplicated load alive when one consumer aborts", async () => {
    let release!: (response: Response) => void;
    let requestSignal: AbortSignal | undefined;
    const firstResponse = new Promise<Response>((resolve) => { release = resolve; });
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal as AbortSignal;
      return firstResponse;
    }) as unknown as typeof fetch;
    const repo = new ApiDataRepository(BASE, fetchFn);
    const firstController = new AbortController();
    const secondController = new AbortController();
    const first = repo.load({ signal: firstController.signal });
    const second = repo.load({ signal: secondController.signal });
    firstController.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(requestSignal?.aborted).toBe(false);
    release(jsonResponse(200, { items: [] }));
    await expect(second).resolves.toMatchObject({ cases: [] });
    expect(requestSignal?.aborted).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("keeps concurrent GETs within the configured limit", async () => {
    let active = 0;
    let maximum = 0;
    const fetchFn = (async (input: RequestInfo | URL) => {
      active += 1;
      maximum = Math.max(maximum, active);
      await Promise.resolve();
      active -= 1;
      const url = String(input);
      if (url.endsWith("/cases?limit=200")) {
        return jsonResponse(200, { items: Array.from({ length: 5 }, (_, i) => ({
          caseId: `case-${i}`, caseReference: `C-${i}`, status: "OPEN",
          createdAt: "now", updatedAt: "now",
        })) });
      }
      return jsonResponse(200, { items: [] });
    }) as typeof fetch;
    await new ApiDataRepository(BASE, fetchFn, { maxConcurrentGets: 2 }).load();
    expect(maximum).toBeLessThanOrEqual(2);
  });

  it("exposes a failed detail as partial state and retries only that detail", async () => {
    const seen: string[] = [];
    let fail = true;
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = String(input);
      seen.push(url);
      if (url.endsWith("/cases?limit=200")) return jsonResponse(200, { items: [{
        caseId: "case-1", caseReference: "C1", status: "OPEN", createdAt: "now", updatedAt: "now",
      }] });
      if (url.endsWith("/records")) return jsonResponse(200, { items: [{
        recordId: "rec-1", caseId: "case-1", recordType: "ANTE_MORTEM", status: "ANALYZED",
        originalFileName: "a.png", contentType: "image/png", sizeBytes: 1, createdAt: "now", updatedAt: "now",
      }] });
      if (url.endsWith("/records/rec-1") && fail) return jsonResponse(503, {});
      return jsonResponse(200, { items: [] });
    }) as typeof fetch;
    const repo = new ApiDataRepository(BASE, fetchFn, { maxRetries: 0 });
    const partial = await repo.load();
    expect(partial.detailErrors).toHaveLength(1);
    expect(partial.detailErrors?.[0].recordId).toBe("rec-1");
    const requestCount = seen.length;
    fail = false;
    const recovered = await repo.load({ detailsOnly: true });
    expect(seen.slice(requestCount)).toEqual([`${BASE}/cases/case-1/records/rec-1`]);
    expect(recovered.detailErrors).toEqual([]);
  });

  it("preserves the last analysis as possibly stale after a partial detail failure", async () => {
    const analysis = {
      analysisId: "ana-1", recordId: "rec-1", caseId: "case-1", status: "COMPLETED",
      simulated: true, imageQuality: { level: "GOOD", limitations: [] }, findings: [],
      createdAt: "now",
    };
    let detailFails = false;
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/cases?limit=200")) return jsonResponse(200, { items: [{
        caseId: "case-1", caseReference: "C1", status: "OPEN", createdAt: "now", updatedAt: "now",
      }] });
      if (url.endsWith("/records")) return jsonResponse(200, { items: [{
        recordId: "rec-1", caseId: "case-1", recordType: "ANTE_MORTEM", status: "ANALYZED",
        originalFileName: "a.png", contentType: "image/png", sizeBytes: 1, createdAt: "now", updatedAt: "now",
      }] });
      if (url.endsWith("/records/rec-1")) {
        return detailFails
          ? jsonResponse(503, {})
          : jsonResponse(200, { ...analysis, latestAnalysis: analysis });
      }
      return jsonResponse(200, { items: [] });
    }) as typeof fetch;
    const repo = new ApiDataRepository(BASE, fetchFn, { maxRetries: 0 });
    await repo.load();
    detailFails = true;
    const partial = await repo.load();
    expect(partial.analyses).toHaveLength(1);
    expect(partial.analyses[0]).toMatchObject({ analysisId: "ana-1", possiblyStale: true });
    expect(partial.detailErrors?.map((item) => item.recordId)).toEqual(["rec-1"]);
  });

  it("a details-only retry based on old state cannot replace newer full-list data", async () => {
    let holdRefreshedDetails = false;
    let releaseOldDetail!: (response: Response) => void;
    let caseListVersion = 0;
    let detailCall = 0;
    const oldDetail = new Promise<Response>((resolve) => { releaseOldDetail = resolve; });
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/cases?limit=200")) {
        caseListVersion += 1;
        return jsonResponse(200, { items: [{
          caseId: "case-1", caseReference: caseListVersion === 1 ? "OLD" : "NEW",
          status: "OPEN", createdAt: "now", updatedAt: "now",
        }] });
      }
      if (url.endsWith("/records")) return jsonResponse(200, { items: [{
        recordId: "rec-1", caseId: "case-1", recordType: "ANTE_MORTEM", status: "ANALYZED",
        originalFileName: "a.png", contentType: "image/png", sizeBytes: 1, createdAt: "now", updatedAt: "now",
      }] });
      if (url.endsWith("/records/rec-1")) {
        detailCall += 1;
        if (detailCall === 1) return jsonResponse(503, {});
        if (holdRefreshedDetails) return oldDetail;
        return jsonResponse(200, { items: [] });
      }
      return jsonResponse(200, { items: [] });
    }) as typeof fetch;
    const repo = new ApiDataRepository(BASE, fetchFn, { maxRetries: 0 });
    await repo.load();
    holdRefreshedDetails = true;
    const partial = repo.load({ detailsOnly: true });
    const full = repo.load();
    await vi.waitFor(() => expect(caseListVersion).toBe(2));
    releaseOldDetail(jsonResponse(200, { items: [] }));
    await Promise.all([partial, full]);
    expect(repo.getState().cases[0].caseReference).toBe("NEW");
  });

  it("retries a GET 429 once and does not retry definitive 4xx responses", async () => {
    vi.useFakeTimers();
    try {
      const calls = vi.fn()
        .mockResolvedValueOnce(jsonResponse(429, {}))
        .mockResolvedValueOnce(jsonResponse(200, { items: [] }));
      const repo = new ApiDataRepository(BASE, calls as unknown as typeof fetch, { maxRetries: 1 });
      const result = repo.load();
      await vi.runAllTimersAsync();
      await expect(result).resolves.toBeTruthy();
      expect(calls).toHaveBeenCalledTimes(2);

      const definitive = vi.fn(async () => jsonResponse(400, {})) as unknown as typeof fetch;
      const noRetryRepo = new ApiDataRepository(BASE, definitive, { maxRetries: 3 });
      await expect(noRetryRepo.load()).rejects.toMatchObject({ status: 400 });
      expect(definitive).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["numeric", "2", 2_000],
    ["HTTP date", "Mon, 14 Dec 2026 00:00:03 GMT", 3_000],
    ["invalid", "not-a-date", 100],
  ])("uses a safe Retry-After delay (%s)", async (_label, retryAfter, expectedDelay) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T00:00:00.000Z"));
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      const fetchFn = vi.fn()
        .mockResolvedValueOnce(responseWithHeaders(503, {}, { "Retry-After": retryAfter }))
        .mockResolvedValueOnce(jsonResponse(200, { items: [] })) as unknown as typeof fetch;
      const repo = new ApiDataRepository(BASE, fetchFn, { maxRetries: 1 });
      const result = repo.load();
      await vi.advanceTimersByTimeAsync(expectedDelay - 1);
      expect(fetchFn).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await expect(result).resolves.toBeTruthy();
      expect(fetchFn).toHaveBeenCalledTimes(2);
    } finally {
      random.mockRestore();
      vi.useRealTimers();
    }
  });

  it("includes JSON body parsing in the GET timeout", async () => {
    const fetchFn = (async (_input: RequestInfo | URL, init?: RequestInit) => ({
      ok: true,
      status: 200,
      json: () => new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      }),
    }) as Response) as typeof fetch;
    const repo = new ApiDataRepository(BASE, fetchFn, { timeoutMs: 5 });
    await expect(repo.load()).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("shares the GET concurrency cap across simultaneous full and partial loads", async () => {
    let active = 0;
    let maximum = 0;
    let detailAttempt = 0;
    const fetchFn = (async (input: RequestInfo | URL) => {
      active += 1;
      maximum = Math.max(maximum, active);
      await Promise.resolve();
      const url = String(input);
      let response: Response;
      if (url.endsWith("/cases?limit=200")) {
        response = jsonResponse(200, { items: [{
          caseId: "case-1", caseReference: "C1", status: "OPEN", createdAt: "now", updatedAt: "now",
        }] });
      } else if (url.endsWith("/records")) {
        response = jsonResponse(200, { items: [{
          recordId: "rec-1", caseId: "case-1", recordType: "ANTE_MORTEM", status: "ANALYZED",
          originalFileName: "a.png", contentType: "image/png", sizeBytes: 1, createdAt: "now", updatedAt: "now",
        }] });
      } else if (url.endsWith("/records/rec-1") && ++detailAttempt === 1) {
        response = jsonResponse(503, {});
      } else {
        response = jsonResponse(200, { items: [] });
      }
      active -= 1;
      return response;
    }) as typeof fetch;
    const repo = new ApiDataRepository(BASE, fetchFn, { maxConcurrentGets: 3, maxRetries: 0 });
    await repo.load();
    maximum = 0;
    await Promise.all([repo.load(), repo.load({ detailsOnly: true })]);
    expect(maximum).toBeLessThanOrEqual(3);
  });

  it("fetches the persisted comparison detail after creation without refreshing listings", async () => {
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") return jsonResponse(201, {
        comparisonId: "cmp-1", anteMortemRecordId: "am", postMortemRecordId: "pm",
        engineVersion: "v1", counts: { concordant: 0, discrepant: 0, indeterminate: 0, notAssessable: 0 },
        toothResults: [], createdAt: "now",
      });
      return jsonResponse(200, {
        comparisonId: "cmp-1", anteMortemRecordId: "am", postMortemRecordId: "pm",
        engineVersion: "v1", counts: { concordant: 0, discrepant: 0, indeterminate: 0, notAssessable: 0 },
        toothResults: [], createdAt: "now",
      });
    }) as unknown as typeof fetch;
    const repo = new ApiDataRepository(BASE, fetchFn);
    await repo.createComparison("c1", "am", "pm");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(String(vi.mocked(fetchFn).mock.calls[1][0])).toContain("/comparisons/cmp-1");
  });
});
