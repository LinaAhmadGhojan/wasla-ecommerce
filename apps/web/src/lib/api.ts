/* Thin fetch client for the FastAPI backend (proxied through Next.js rewrites at /api). */

export const TOKEN_KEY = "wasla_token";
export const USER_KEY = "wasla_user";

export class ApiError extends Error {
  status: number;
  data: any;
  errors: Record<string, string[]>;
  constructor(status: number, data: any) {
    const message = (data && (data.message || data.detail)) || `HTTP ${status}`;
    super(typeof message === "string" ? message : "حدث خطأ غير متوقع");
    this.status = status;
    this.data = data;
    this.errors = (data && data.errors) || {};
  }
  /** First validation message for a field (or the generic message). */
  field(name: string): string | undefined {
    return this.errors?.[name]?.[0];
  }
  get flat(): string {
    const all = Object.values(this.errors || {}).flat();
    return all.length ? all.join(" ") : this.message;
  }
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

type Opts = {
  params?: Record<string, any>;
  body?: any;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  token?: string | null;
};

function qs(params?: Record<string, any>): string {
  if (!params) return "";
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "" || v === false) continue;
    p.set(k, v === true ? "1" : String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

async function request<T = any>(method: string, path: string, opts: Opts = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", ...(opts.headers || {}) };
  const token = opts.token === undefined ? getToken() : opts.token;
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) {
    body = opts.body;
  } else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`/api${path}${qs(opts.params)}`, { method, headers, body, signal: opts.signal });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }
  if (!res.ok) {
    if (res.status === 401 && token && onUnauthorized) onUnauthorized();
    throw new ApiError(res.status, data);
  }
  return data as T;
}

export const api = {
  get: <T = any>(path: string, params?: Record<string, any>, o?: Opts) => request<T>("GET", path, { ...o, params }),
  post: <T = any>(path: string, body?: any, o?: Opts) => request<T>("POST", path, { ...o, body }),
  put: <T = any>(path: string, body?: any, o?: Opts) => request<T>("PUT", path, { ...o, body }),
  patch: <T = any>(path: string, body?: any, o?: Opts) => request<T>("PATCH", path, { ...o, body }),
  delete: <T = any>(path: string, params?: Record<string, any>, o?: Opts) => request<T>("DELETE", path, { ...o, params }),
};

/** Build a FormData from a plain object (arrays of Files are appended repeatedly, objects JSON-encoded). */
export function toForm(obj: Record<string, any>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) v.forEach((x) => fd.append(k, x));
    else if (v instanceof File || v instanceof Blob) fd.append(k, v);
    else if (typeof v === "object") fd.append(k, JSON.stringify(v));
    else if (typeof v === "boolean") fd.append(k, v ? "1" : "0");
    else fd.append(k, String(v));
  }
  return fd;
}

export function errMsg(e: unknown, fallback = "تعذّر إتمام العملية."): string {
  if (e instanceof ApiError) return e.flat || fallback;
  return fallback;
}
