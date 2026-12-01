// Every failure carries a stable code and, where the person can fix it, the next step (usually a page on equai.top).
import { links } from "./regions.js";

export type ErrorCode =
  | "NOT_LOGGED_IN"
  | "KEY_INVALID"
  | "ACCOUNT_PENDING"
  | "ACCOUNT_SUSPENDED"
  | "INSUFFICIENT_BALANCE"
  | "CONFIRM_REQUIRED"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "SERVICE_UNAVAILABLE"
  | "NETWORK"
  | "LOGIN_EXPIRED"
  | "LOGIN_DENIED";

export interface NextAction {
  type: "login" | "recharge" | "confirm" | "contact" | "retry" | "fix_input";
  message: string;
  url?: string;
  contact_url?: string;
  tool?: string;
  command?: string;
}

export class EquaiError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public nextAction?: NextAction,
    public status?: number,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }

  toJSON() {
    return {
      ok: false,
      error: { code: this.code, message: this.message, status: this.status, next_action: this.nextAction, ...this.details },
    };
  }
}

export const loginAction = (message = "请先登录 EQUAI"): NextAction => ({
  type: "login",
  message,
  tool: "equai_login",
  command: "equai login",
});

export const TRIAL_HINT = "想先免费试用，可以联系负责人免费领取试用积分";

export const rechargeAction = (message: string, points?: number): NextAction => ({
  type: "recharge",
  message,
  url: links.recharge(points),
});

// a pending account: free trial points from the person in charge, or a top-up
export const openAction = (points?: number): NextAction => ({
  type: "recharge",
  message: `账户还没开通：${TRIAL_HINT}，也可以直接充值开通`,
  url: links.recharge(points),
  contact_url: links.contact(),
});

function detailText(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail.map((item) => (item && typeof item === "object" && "msg" in item ? String(item.msg) : String(item))).join("；");
  }
  return detail ? JSON.stringify(detail) : "";
}

export function fromResponse(status: number, body: unknown, hadKey: boolean): EquaiError {
  const message = detailText((body as { detail?: unknown })?.detail) || `请求失败 (HTTP ${status})`;
  if (status === 401) {
    return hadKey
      ? new EquaiError("KEY_INVALID", "登录已失效或 API Key 已撤销，请重新登录", loginAction("请重新登录 EQUAI"), status)
      : new EquaiError("NOT_LOGGED_IN", "还没有登录 EQUAI", loginAction(), status);
  }
  if (status === 402) {
    return new EquaiError("INSUFFICIENT_BALANCE", message, rechargeAction("积分不足，请到 EQUAI 网站充值"), status);
  }
  if (status === 403 && /未启用|尚未开通|未开通/.test(message)) {
    return new EquaiError("ACCOUNT_PENDING", "账户还没开通", openAction(), status);
  }
  if (status === 403 && /暂停/.test(message)) {
    return new EquaiError("ACCOUNT_SUSPENDED", message, { type: "contact", message: "请联系 EQUAI 客服", url: links.console() }, status);
  }
  if (status === 404) return new EquaiError("NOT_FOUND", message, undefined, status);
  if (status === 409) return new EquaiError("CONFLICT", message, undefined, status);
  if (status === 413 || status === 422) {
    return new EquaiError("INVALID_INPUT", message, { type: "fix_input", message: "请根据提示修改参数后重试" }, status);
  }
  if (status === 429) return new EquaiError("RATE_LIMITED", message, { type: "retry", message: "请求太频繁，请稍等一会儿再试" }, status);
  return new EquaiError("SERVICE_UNAVAILABLE", message, { type: "retry", message: "EQUAI 服务暂时不可用，请稍后重试" }, status);
}
