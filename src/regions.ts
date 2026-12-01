// API 线路：国内 / 备用是同一套服务（Key、积分、任务通用）。第一次使用时同时探测两条线路，谁先通用谁，
// 结果缓存 24 小时；当前线路连不上时 client.ts 会自动换另一条。两条都直连广州（国内 api.a805k6.cn、备用 equai.top），网站统一是 equai.top。
import { load, update, type Region } from "./config.js";

export const REGIONS: Record<Region, string> = {
  cn: "https://api.a805k6.cn",
  global: "https://equai.top",
};
export const REGION_LABEL: Record<Region, string> = { cn: "国内", global: "备用" };
export const SITE = (process.env.EQUAI_SITE_URL || "https://equai.top").replace(/\/$/, "");

const CACHE_MS = 24 * 3600 * 1000;
const PROBE_TIMEOUT_MS = 5000;

export interface Route {
  region: Region | "custom";
  base: string;
  latencyMs?: number;
}

async function probe(base: string): Promise<number> {
  const started = performance.now();
  const response = await fetch(`${base}/health`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return Math.round(performance.now() - started);
}

function forced(): Route | undefined {
  const custom = process.env.EQUAI_BASE_URL;
  if (custom) return { region: "custom", base: custom.replace(/\/$/, "") };
  const env = process.env.EQUAI_REGION as Region | undefined;
  if (env && env in REGIONS) return { region: env, base: REGIONS[env] };
  return undefined;
}

export async function route(refresh = false): Promise<Route> {
  const fixed = forced();
  if (fixed) return fixed;
  const config = load();
  if (!refresh && config.region && Date.now() - (config.regionCheckedAt || 0) < CACHE_MS) {
    return { region: config.region, base: REGIONS[config.region] };
  }
  const regions = Object.keys(REGIONS) as Region[];
  let winner: { region: Region; latencyMs: number } | undefined;
  try {
    winner = await Promise.any(regions.map(async (region) => ({ region, latencyMs: await probe(REGIONS[region]) })));
  } catch {
    // both unreachable: keep the last choice (or 国内) and let the request report the network error
  }
  const region = winner?.region || config.region || "cn";
  if (winner) remember(region);
  return { region, base: REGIONS[region], latencyMs: winner?.latencyMs };
}

export function remember(region: Region): void {
  update((config) => {
    config.region = region;
    config.regionCheckedAt = Date.now();
  });
}

export function fallback(current: Route): Route | undefined {
  if (current.region === "custom" || forced()) return undefined;
  const other: Region = current.region === "cn" ? "global" : "cn";
  return { region: other, base: REGIONS[other] };
}

export const links = {
  console: () => `${SITE}/#overview`,
  ledger: () => `${SITE}/#ledger`,
  keys: () => `${SITE}/#keys`,
  contact: () => `${SITE}/#contact`,
  recharge: (points?: number) => (points ? `${SITE}/#recharge?points=${points}` : `${SITE}/#recharge`),
};

// Suggest a round top-up that covers what is missing: 10, 20, 50, 100, 200, 500 ...
export function suggestTopUp(missing: number): number {
  const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
  return steps.find((step) => step >= missing) || Math.ceil(missing / 1000) * 1000;
}
