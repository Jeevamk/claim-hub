import { session } from "./session";

/**
 * Thin fetch wrapper for the ClaimHub API.
 * - adds the bearer token and, for Super Admins, the organization they work in
 * - unwraps the { success, data, meta } envelope
 * - turns error responses into ApiError with the server's code and field details
 */

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Page<T> {
  data: T[];
  meta: PageMeta;
}

export interface FieldIssue {
  path: string;
  message: string;
  code?: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** Field-level problems (validation errors) keyed by field path */
  get fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    return Object.fromEntries(
      (this.details as FieldIssue[]).filter((d) => d && typeof d.path === "string").map((d) => [d.path, d.message]),
    );
  }
}

/**
 * Where the API lives. Empty (the default) means the same origin: the Vite proxy in
 * development and nginx in Docker. A hosted frontend (Vercel) sets VITE_API_URL to the API's address.
 */
export const API_BASE_URL = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

/** Fired when the server rejects our token; the auth provider signs the user out. */
export const UNAUTHORIZED_EVENT = "claimhub:unauthorized";

export const ORGANIZATION_HEADER = "X-Organization-Id";

type Query = Record<string, string | number | boolean | null | undefined | string[]>;

export const buildQuery = (query?: Query) => {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
};

interface RequestOptions {
  method?: string;
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
}

const send = async (path: string, { method = "GET", query, body, signal }: RequestOptions = {}) => {
  const headers = new Headers({ Accept: "application/json" });
  const token = session.getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const organizationId = session.getOrganizationId();
  if (organizationId) headers.set(ORGANIZATION_HEADER, organizationId);

  let payload: BodyInit | undefined;
  if (body instanceof FormData) {
    payload = body; // the browser sets the multipart boundary
  } else if (body !== undefined) {
    headers.set("Content-Type", "application/json");
    payload = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api${path}${buildQuery(query)}`, { method, headers, body: payload, signal });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the server. Check your connection and try again.");
  }

  if (!response.ok) {
    const json = await response.json().catch(() => null);
    const error = json?.error;
    if (response.status === 401 && token) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(
      response.status,
      error?.code ?? "HTTP_ERROR",
      error?.message ?? `Request failed (${response.status})`,
      error?.details,
    );
  }
  return response;
};

const json = async <T>(path: string, options?: RequestOptions) => {
  const response = await send(path, options);
  if (response.status === 204) return { data: undefined as T, meta: undefined };
  const body = (await response.json()) as { data: T; meta?: PageMeta };
  return body;
};

export const api = {
  get: async <T>(path: string, query?: Query, signal?: AbortSignal) => (await json<T>(path, { query, signal })).data,
  /** Paged list endpoints: returns the rows and the paging metadata */
  page: async <T>(path: string, query?: Query, signal?: AbortSignal): Promise<Page<T>> => {
    const body = await json<T[]>(path, { query, signal });
    return { data: body.data, meta: body.meta ?? { page: 1, limit: body.data.length, total: body.data.length, totalPages: 1 } };
  },
  post: async <T>(path: string, body?: unknown) => (await json<T>(path, { method: "POST", body })).data,
  patch: async <T>(path: string, body?: unknown) => (await json<T>(path, { method: "PATCH", body })).data,
  put: async <T>(path: string, body?: unknown) => (await json<T>(path, { method: "PUT", body })).data,
  delete: async <T = void>(path: string) => (await json<T>(path, { method: "DELETE" })).data,
  /** Files (document downloads, CSV exports) */
  blob: async (path: string, query?: Query) => {
    const response = await send(path, { query });
    const disposition = response.headers.get("Content-Disposition") ?? "";
    const fileName = /filename="([^"]+)"/.exec(disposition)?.[1];
    return { blob: await response.blob(), fileName };
  },
};

/** A readable message for any thrown value. */
export const errorMessage = (error: unknown) =>
  error instanceof ApiError || error instanceof Error ? error.message : "Something went wrong";
