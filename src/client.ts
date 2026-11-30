// HTTP to the EQUAI API on the chosen line, falling back to the other line when a request cannot connect.
import { apiKey } from "./config.js";
import { EquaiError, fromResponse, loginAction } from "./errors.js";
import { fallback, remember, route, type Route } from "./regions.js";
import { VERSION } from "./version.js";

export interface RequestOptions {
  json?: unknown;
  form?: FormData;
  auth?: boolean;
  headers?: Record<string, string>;
  timeoutMs?: number;
  // safe to send again on the other line (GETs, and POSTs carrying an Idempotency-Key)
  retryable?: boolean;
}

let agent = "cli";
export function setAgent(name: string): void {
  agent = name.replace(/[^\w .-]/g, "").slice(0, 40) || "cli";
}

async function send(target: Route, method: string, path: string, options: RequestOptions, key?: string) {
  const headers: Record<string, string> = { "User-Agent": `equai-cli/${VERSION} (${agent})`, ...options.headers };
  if (key) headers.Authorization = `Bearer ${key}`;
  let body: BodyInit | undefined;
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  } else if (options.form) {
    body = options.form;
  }
  return fetch(`${target.base}${path}`, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(options.timeoutMs ?? 60_000),
  });
}

export async function request<T = any>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  const key = options.auth === false ? undefined : apiKey();
  if (options.auth !== false && !key) throw new EquaiError("NOT_LOGGED_IN", "还没有登录 EQUAI", loginAction());
  const retryable = options.retryable ?? method === "GET";
  let target = await route();
  let response: Response;
  try {
    response = await send(target, method, path, options, key);
  } catch (first) {
    const other = retryable ? fallback(target) : undefined;
    if (!other) throw networkError(first);
    try {
      response = await send(other, method, path, options, key);
      remember(other.region as "cn" | "global");
      target = other;
    } catch (second) {
      throw networkError(second);
    }
  }
  const text = await response.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    // not JSON (an HTML error page from a proxy): keep the text
  }
  if (!response.ok) throw fromResponse(response.status, body, Boolean(key));
  return body as T;
}

function networkError(error: unknown): EquaiError {
  const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
  return new EquaiError("NETWORK", timeout ? "连接 EQUAI 超时，请检查网络后重试" : "无法连接 EQUAI，请检查网络后重试", {
    type: "retry",
    message: "可以设置 EQUAI_REGION=cn 或 global 手动指定线路",
  });
}
