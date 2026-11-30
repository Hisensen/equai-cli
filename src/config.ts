// Local state in ~/.equai/config.json (EQUAI_HOME overrides the folder). Holds the API key, so it is 0600.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type Region = "cn" | "global";

export interface Config {
  apiKey?: string;
  account?: { id: string; username: string };
  region?: Region;
  regionCheckedAt?: number;
  pendingLogin?: { deviceCode: string; userCode: string; verificationUrl: string; expiresAt: number };
  welcomed?: boolean;
}

export function home(): string {
  return process.env.EQUAI_HOME || join(homedir(), ".equai");
}

function file(): string {
  return join(home(), "config.json");
}

export function load(): Config {
  try {
    return JSON.parse(readFileSync(file(), "utf8")) as Config;
  } catch {
    return {};
  }
}

export function save(config: Config): void {
  mkdirSync(home(), { recursive: true, mode: 0o700 });
  const tmp = `${file()}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(config, null, 2), { mode: 0o600 });
  renameSync(tmp, file());
  chmodSync(file(), 0o600);
}

export function update(change: (config: Config) => void): Config {
  const config = load();
  change(config);
  save(config);
  return config;
}

export function apiKey(): string | undefined {
  return process.env.EQUAI_API_KEY || load().apiKey;
}

export function readCache<T>(name: string, maxAgeMs: number): T | undefined {
  const path = join(home(), `${name}.cache.json`);
  if (!existsSync(path)) return undefined;
  try {
    const { at, value } = JSON.parse(readFileSync(path, "utf8"));
    return Date.now() - at < maxAgeMs ? (value as T) : undefined;
  } catch {
    return undefined;
  }
}

export function writeCache(name: string, value: unknown): void {
  mkdirSync(home(), { recursive: true, mode: 0o700 });
  writeFileSync(join(home(), `${name}.cache.json`), JSON.stringify({ at: Date.now(), value }));
}
