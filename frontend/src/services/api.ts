// HTTP client scaffold (T-01). Endpoint-specific calls (cases, records,
// comparisons) are implemented in T-08 on top of requestJson below.
//
// The frontend never talks to AWS directly: the only configuration it
// needs is the public API base URL (VITE_API_BASE_URL). No credentials.

import type { ApiErrorBody } from "../types";

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  /** Optional field-level details from the API error envelope. */
  readonly details?: Array<{ field: string; message: string }>;

  constructor(
    code: string,
    message: string,
    status: number,
    details?: Array<{ field: string; message: string }>,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function getApiBaseUrl(): string {
  return (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, "") ?? "";
}

export async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl) {
    throw new ApiClientError(
      "CONFIGURATION_ERROR",
      "Falta configurar VITE_API_BASE_URL (ver frontend/.env.example).",
      0,
    );
  }

  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });

  if (!response.ok) {
    let code = "HTTP_ERROR";
    let message = `La API respondió ${response.status}.`;
    let details: Array<{ field: string; message: string }> | undefined;
    try {
      const body = (await response.json()) as ApiErrorBody & {
        error?: { code: string; message: string; details?: Array<{ field: string; message: string }> };
      };
      if (body.error) {
        code = body.error.code;
        message = body.error.message;
        details = body.error.details;
      }
    } catch {
      // Non-JSON error body: keep the generic message above.
    }
    throw new ApiClientError(code, message, response.status, details);
  }

  return (await response.json()) as T;
}
