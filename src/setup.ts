// equai setup：找到这台电脑上装的 AI 工具，挨个登记 EQUAI 的 MCP 服务；Claude Code 另外装上 skill。
// equai setup <工具> 只登记一个；equai setup --list 看支持哪些。
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CLIENTS, MANUAL_CLIENTS, SetupError, snippet } from "./clients.js";
import { EquaiError } from "./errors.js";

const here = dirname(fileURLToPath(import.meta.url));

// how the agent should start `equai mcp`: the npx copy, a global install, or this checkout (development)
function launcher(): string[] {
  const script = realpathSync(process.argv[1] || join(here, "cli.js"));
  if (/[\\/]_npx[\\/]/.test(script)) return ["npx", "-y", "equai-cli@latest", "mcp"];
  const which = spawnSync(process.platform === "win32" ? "where" : "which", ["equai"], { encoding: "utf8" });
  if (which.status === 0 && which.stdout.trim()) {
    try {
      if (realpathSync(which.stdout.trim().split("\n")[0]) === script) return ["equai", "mcp"];
    } catch {
      // fall through to the absolute path
    }
  }
  return [process.execPath, script, "mcp"];
}

function installSkill(): string {
  const skills = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "skills", "equai");
  mkdirSync(skills, { recursive: true });
  copyFileSync(resolve(here, "..", "skill", "SKILL.md"), join(skills, "SKILL.md"));
  return join(skills, "SKILL.md");
}

export function listClients() {
  return {
    ok: true,
    automatic: CLIENTS.map((client) => ({ id: client.id, name: client.name, installed: client.installed() })),
    manual: MANUAL_CLIENTS,
  };
}

export async function setup(target?: string) {
  const command = launcher();
  const chosen = target ? CLIENTS.filter((client) => client.id === target) : CLIENTS.filter((client) => client.installed());
  if (target && !chosen.length) {
    throw new EquaiError("INVALID_INPUT", `不认识「${target}」。支持：${CLIENTS.map((c) => c.id).join("、")}；其他工具请用 equai setup --print 复制配置`);
  }
  const done: string[] = [];
  const failed: string[] = [];
  for (const client of chosen) {
    if (target && !client.installed()) {
      failed.push(`${client.name}：这台电脑上没有找到，装好后再运行一次`);
      continue;
    }
    try {
      done.push(`${client.name}：${client.register(command)}`);
      if (client.id === "claude") done.push(`Claude Code：已安装 EQUAI skill（${installSkill()}）`);
    } catch (error) {
      failed.push(`${client.name}：${error instanceof SetupError ? error.message : (error as Error).message}`);
    }
  }
  const manual = [
    `${MANUAL_CLIENTS.join("、")}：在它的 MCP 设置里「添加 / 手动配置」，粘贴下面这段：`,
    snippet(command),
  ];
  if (!chosen.length) failed.push("这台电脑上没有找到可以自动配置的 AI 工具");
  if (done.length) done.push("重启这些 AI 工具后，直接说「用 EQUAI 生成一个视频」就可以开始");
  return { ok: true, command, done, failed, manual };
}

export function printSnippet() {
  return { ok: true, config: JSON.parse(snippet(launcher())), hint: "粘贴到任何支持 MCP 的 AI 工具的 MCP 配置里" };
}

