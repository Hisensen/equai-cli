// 花钱前的统一检查：账户开通了吗、积分够吗、超过确认线（默认 5 积分）用户同意了吗。
// 不够就直接给充值链接，不浪费上传时间；最终扣费仍以服务端为准。
import { intro, me } from "./account.js";
import { EquaiError, openAction, rechargeAction } from "./errors.js";
import { suggestTopUp } from "./regions.js";

export function confirmAbove(): number {
  const raw = process.env.EQUAI_CONFIRM_ABOVE;
  const value = raw ? Number(raw) : NaN;
  return Number.isFinite(value) ? value : 5;
}

export async function price(feature: string, option: string): Promise<number | undefined> {
  const row = (await intro()).pricing.find((item) => item.feature === feature && item.option.toUpperCase() === option.toUpperCase());
  return row?.points;
}

export interface Spend {
  estimate?: number;
  balance_before: number;
}

// estimate: what this request should cost (undefined when it can only be known on the server)
export async function guard(estimate: number | undefined, what: string, confirm?: boolean): Promise<Spend> {
  const account = await me();
  const balance = Number(account.balance) || 0;
  if (account.status === "pending") {
    throw new EquaiError("ACCOUNT_PENDING", "账户还没开通", openAction(suggestTopUp(estimate || 1)));
  }
  if (account.status !== "active") {
    throw new EquaiError("ACCOUNT_SUSPENDED", account.next_action?.message || "账户已暂停", account.next_action);
  }
  if (estimate !== undefined && balance < estimate) {
    const points = suggestTopUp(estimate - balance);
    throw new EquaiError("INSUFFICIENT_BALANCE", `${what}需要 ${estimate} 积分，当前余额 ${balance} 积分`,
      rechargeAction(`请到 EQUAI 网站充值（建议 ${points} 积分）`, points), 402, { estimate, balance });
  }
  if (estimate !== undefined && estimate > confirmAbove() && !confirm) {
    throw new EquaiError("CONFIRM_REQUIRED", `${what}需要 ${estimate} 积分（当前余额 ${balance}），超过 ${confirmAbove()} 积分需要先确认`,
      { type: "confirm", message: "请把花费告诉用户，用户同意后带上 confirm=true 再次提交" }, undefined, { estimate, balance });
  }
  return { estimate, balance_before: balance };
}

// 0.1 + 0.2 style noise out of point sums
export const round = (value: number) => Math.round(value * 1000) / 1000;
