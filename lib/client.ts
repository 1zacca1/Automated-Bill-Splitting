import { ERROR_CODES, type Action, type CreateInput, type ErrorCode } from "./schema";
import type { ScannedReceipt } from "./receipt";
import type { BillView } from "./views";

/** Everything the browser asks of the server. */

export class ApiError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

export const errorCode = (error: unknown): ErrorCode =>
  error instanceof ApiError ? error.code : "server_error";

async function call<T>(path: string, init: RequestInit, timeoutMs = 20_000): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new ApiError("offline");
  }
  const body: unknown = await response.json().catch(() => null);
  if (response.ok && body !== null) return body as T;
  const code = (body as { error?: ErrorCode } | null)?.error;
  if (code && ERROR_CODES.includes(code)) throw new ApiError(code);
  throw new ApiError(response.status === 413 ? "scan_too_large" : "server_error");
}

const json = (body: unknown, token?: string | null): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...auth(token) },
  body: JSON.stringify(body),
});
const auth = (token?: string | null): Record<string, string> =>
  token ? { Authorization: `Bearer ${token}` } : {};

export const api = {
  create: (input: CreateInput) =>
    call<{ id: string; token: string }>("/api/bills", json(input)),
  get: (id: string, token: string | null) =>
    call<BillView>(`/api/bills/${encodeURIComponent(id)}`, { headers: auth(token) }),
  join: (id: string, name: string) =>
    call<{ token: string; view: BillView }>(
      `/api/bills/${encodeURIComponent(id)}/join`,
      json({ name }),
    ),
  act: (id: string, token: string | null, action: Action) =>
    call<BillView>(`/api/bills/${encodeURIComponent(id)}/actions`, json(action, token)),
  scan: (photo: Blob) =>
    call<ScannedReceipt>(
      "/api/scan",
      { method: "POST", headers: { "Content-Type": photo.type }, body: photo },
      280_000,
    ),
};

/** Browser storage that keeps working (for this visit) when the browser blocks it. */
const fallback = new Map<string, string>();
export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key) ?? fallback.get(key) ?? null;
    } catch {
      return fallback.get(key) ?? null;
    }
  },
  set(key: string, value: string) {
    fallback.set(key, value);
    try {
      localStorage.setItem(key, value);
    } catch {}
  },
  remove(key: string) {
    fallback.delete(key);
    try {
      localStorage.removeItem(key);
    } catch {}
  },
};

export const tokenKey = (billId: string) => `bill-token:${billId}`;
export const DRAFT_KEY = "bill-draft";
