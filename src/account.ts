// 账户：登录（浏览器授权）、状态、欢迎语、产品介绍和价格。登录、充值、看积分都在 equai.vip 网站上完成。
import { hostname } from "node:os";
import { request } from "./client.js";
import { apiKey, load, readCache, update, writeCache } from "./config.js";
import { EquaiError, loginAction } from "./errors.js";
import { links, REGION_LABEL, route, SITE } from "./regions.js";

export interface PriceRow {
  feature: string;
  option: string;
  points: number;
  unit: string;
}

export interface Intro {
  welcome: string;
  vision: string;
  tagline: string;
  notes: string[];
  examples: string[];
  features: { id: string; name: string; category: string; description: string; capabilities: string[]; access: string }[];
  pricing: PriceRow[];
  links: Record<string, string>;
}

// used only when the API cannot be reached; the server's /v1/public/intro is the source of truth
const OFFLINE_INTRO: Intro = {
  welcome: "欢迎使用 EQUAI！",
  vision: "让每个人都能用上好的 AI。",
  tagline: "不需要懂技术，直接说出你想要的画面，EQUAI 会自动优化描述并生成作品。",
  notes: ["1 元 = 1 积分，按次计费", "生成失败自动全额退回积分"],
  examples: ["把 cover.png 做成一个 5 秒的视频，镜头缓慢推进"],
  features: [],
  pricing: [],
  links: { site: SITE },
};

export async function intro(): Promise<Intro> {
  const cached = readCache<Intro>("intro", 3600_000);
  if (cached) return cached;
  try {
    const value = await request<Intro>("GET", "/v1/public/intro", { auth: false });
    writeCache("intro", value);
    return value;
  } catch {
    return readCache<Intro>("intro", Infinity) || OFFLINE_INTRO;
  }
}

export async function videoPrice(quality: string): Promise<number | undefined> {
  const row = (await intro()).pricing.find((item) => item.feature === "视频生成" && item.option === quality.toUpperCase());
  return row?.points;
}

async function welcomeBlock() {
  const value = await intro();
  return {
    title: value.welcome,
    vision: value.vision,
    tagline: value.tagline,
    features: value.features.map((item) => ({ name: item.name, description: item.description, where: item.access === "web" ? "网站" : "命令行 / AI 助手" })),
    examples: value.examples,
    notes: value.notes,
    site: SITE,
  };
}

// The first status call of a new install carries the welcome; later ones do not.
async function takeWelcome() {
  if (load().welcomed) return undefined;
  const block = await welcomeBlock();
  update((config) => {
    config.welcomed = true;
  });
  return block;
}

async function affordable(balance: number) {
  const result: Record<string, number> = {};
  for (const quality of ["720p", "1080p", "2k"]) {
    const price = await videoPrice(quality);
    if (price) result[`${quality.toUpperCase()} 视频`] = Math.floor(balance / price);
  }
  return result;
}

export async function me(): Promise<any> {
  return request("GET", "/v1/account/me");
}

export async function status() {
  const line = await route();
  const where = {
    line: line.region === "custom" ? line.base : `${REGION_LABEL[line.region]}（${line.base}）`,
    site: SITE,
  };
  const welcome = await takeWelcome();
  if (!apiKey()) {
    return { ok: true, logged_in: false, ...where, next_action: loginAction(), welcome };
  }
  let account: any;
  try {
    account = await me();
  } catch (error) {
    if (error instanceof EquaiError && error.code === "KEY_INVALID") {
      return { ok: true, logged_in: false, key_invalid: true, ...where, next_action: error.nextAction, welcome };
    }
    throw error;
  }
  return {
    ok: true,
    logged_in: true,
    username: account.username,
    account_status: account.status,
    balance: account.balance,
    reserved: account.reserved,
    can_generate: account.can_generate,
    can_make: await affordable(Number(account.balance) || 0),
    next_action: account.next_action || undefined,
    usage: account.usage,
    links: { ledger: links.ledger(), recharge: links.recharge(), console: links.console() },
    ...where,
    welcome,
  };
}

// ---------------------------------------------------------------- login (browser authorization)

export function clientName(agentName?: string): string {
  const host = hostname().replace(/\.local$/, "").slice(0, 20);
  return `${agentName || "EQUAI CLI"} · ${host}`.slice(0, 40);
}

export async function loginStart(agentName?: string, force = false) {
  if (apiKey() && !force) {
    try {
      const current = await me();
      return { ok: true, already_logged_in: true, username: current.username, balance: current.balance, next_action: current.next_action || undefined };
    } catch (error) {
      if (!(error instanceof EquaiError && error.code === "KEY_INVALID")) throw error;
    }
  }
  const pending = load().pendingLogin;
  if (pending && pending.expiresAt > Date.now() + 60_000) {
    return { ok: true, verification_url: pending.verificationUrl, user_code: pending.userCode, expires_in: Math.round((pending.expiresAt - Date.now()) / 1000) };
  }
  const started = await request("POST", "/v1/cli/auth/start", { auth: false, json: { client_name: clientName(agentName) }, retryable: false });
  update((config) => {
    config.pendingLogin = {
      deviceCode: started.device_code,
      userCode: started.user_code,
      verificationUrl: started.verification_url,
      expiresAt: Date.now() + started.expires_in * 1000,
    };
  });
  return { ok: true, verification_url: started.verification_url, user_code: started.user_code, expires_in: started.expires_in };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function loginCheck(waitSeconds = 0) {
  const pending = load().pendingLogin;
  if (!pending) {
    if (apiKey()) return { ok: true, logged_in: true };
    throw new EquaiError("NOT_LOGGED_IN", "还没有开始登录", loginAction("请先调用 equai_login 获取授权链接"));
  }
  const deadline = Date.now() + waitSeconds * 1000;
  for (;;) {
    const result = await request("POST", "/v1/cli/auth/poll", { auth: false, json: { device_code: pending.deviceCode }, retryable: true });
    if (result.status === "approved") {
      update((config) => {
        config.apiKey = result.api_key;
        config.account = { id: result.account.id, username: result.account.username };
        delete config.pendingLogin;
      });
      return {
        ok: true,
        logged_in: true,
        username: result.account.username,
        account_status: result.account.status,
        balance: result.account.balance,
        can_generate: result.account.can_generate,
        next_action: result.account.next_action || undefined,
      };
    }
    if (result.status !== "pending") {
      update((config) => {
        delete config.pendingLogin;
      });
      if (result.status === "denied") throw new EquaiError("LOGIN_DENIED", "授权被拒绝了", loginAction("如需登录，请重新发起"));
      throw new EquaiError("LOGIN_EXPIRED", "授权链接已过期", loginAction("请重新发起登录"));
    }
    if (Date.now() + (result.interval || 3) * 1000 > deadline) break;
    await sleep((result.interval || 3) * 1000);
  }
  return {
    ok: true,
    logged_in: false,
    waiting: true,
    verification_url: pending.verificationUrl,
    user_code: pending.userCode,
    message: "还在等用户在网页上授权",
  };
}

export function logout() {
  update((config) => {
    delete config.apiKey;
    delete config.account;
    delete config.pendingLogin;
  });
  return { ok: true, logged_out: true, message: "本机已退出登录。如需彻底作废这个 Key，请到网站的 API Key 页面撤销", url: links.keys() };
}

export async function recharge(points?: number) {
  return {
    ok: true,
    url: links.recharge(points && points > 0 ? Math.ceil(points) : undefined),
    message: "请在 EQUAI 网站上用支付宝扫码充值（1 元 = 1 积分），到账后回到这里继续",
    ledger: links.ledger(),
  };
}
