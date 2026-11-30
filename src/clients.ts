// The AI tools `equai setup` knows how to register the MCP server with. A tool's own `mcp add` command is used
// when there is one; otherwise its JSON config file gets one "equai" entry (backed up first, nothing else touched).
// A tool counts as installed when its command or its config folder exists: nothing is created for absent tools.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { dirname, join } from "node:path";

export interface Client {
  id: string;
  name: string;
  installed: () => boolean;
  register: (command: string[]) => string; // what was done, for the summary
}

const home = () => homedir();
const appData = () => process.env.APPDATA || join(home(), "AppData", "Roaming");

// per-OS user config folder of a desktop app (VS Code, Claude Desktop ...)
function appConfig(name: string): string {
  if (platform() === "darwin") return join(home(), "Library", "Application Support", name);
  if (platform() === "win32") return join(appData(), name);
  return join(home(), ".config", name);
}

export function hasCommand(command: string): boolean {
  return spawnSync(command, ["--version"], { stdio: "ignore", shell: platform() === "win32" }).status === 0;
}

function run(command: string, args: string[]) {
  return spawnSync(command, args, { encoding: "utf8", shell: platform() === "win32" });
}

export class SetupError extends Error {}

// add / replace one server entry in a JSON config: { [key]: { equai: entry } }
function writeJson(path: string, key: string, entry: object): string {
  let config: Record<string, any> = {};
  if (existsSync(path)) {
    const text = readFileSync(path, "utf8");
    try {
      config = text.trim() ? JSON.parse(text) : {};
    } catch {
      throw new SetupError(`${path} 不是标准 JSON（可能带注释），为了不弄坏它没有修改，请手动加入下面的配置`);
    }
    if (typeof config !== "object" || Array.isArray(config) || config === null) throw new SetupError(`${path} 的格式不认识，没有修改`);
    copyFileSync(path, `${path}.equai-backup`);
  } else {
    mkdirSync(dirname(path), { recursive: true });
  }
  config[key] = { ...(config[key] || {}), equai: entry };
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  return path;
}

const stdio = (command: string[]) => ({ command: command[0], args: command.slice(1) });

function jsonClient(id: string, name: string, folder: () => string, file: string, key = "mcpServers", shape = stdio): Client {
  return {
    id,
    name,
    installed: () => existsSync(folder()),
    register: (command) => `已写入 ${writeJson(join(folder(), file), key, shape(command))}`,
  };
}

function cliClient(id: string, name: string, binary: string, args: (command: string[]) => string[], remove: string[]): Client {
  return {
    id,
    name,
    installed: () => hasCommand(binary),
    register: (command) => {
      run(binary, remove);
      const added = run(binary, args(command));
      if (added.status !== 0) throw new SetupError(`${binary} 登记失败：${(added.stderr || added.stdout).trim()}`);
      return `已用 ${binary} 命令登记`;
    },
  };
}

export const CLIENTS: Client[] = [
  cliClient("codex", "Codex", "codex", (c) => ["mcp", "add", "equai", "--", ...c], ["mcp", "remove", "equai"]),
  cliClient("claude", "Claude Code", "claude", (c) => ["mcp", "add", "--scope", "user", "equai", "--", ...c], ["mcp", "remove", "--scope", "user", "equai"]),
  jsonClient("claude-desktop", "Claude 桌面版", () => appConfig("Claude"), "claude_desktop_config.json"),
  jsonClient("cursor", "Cursor", () => join(home(), ".cursor"), "mcp.json"),
  jsonClient("windsurf", "Windsurf", () => join(home(), ".codeium", "windsurf"), "mcp_config.json"),
  jsonClient("gemini", "Gemini CLI", () => join(home(), ".gemini"), "settings.json"),
  jsonClient("qwen", "Qwen Code", () => join(home(), ".qwen"), "settings.json"),
  jsonClient("vscode", "VS Code（Copilot）", () => join(appConfig("Code"), "User"), "mcp.json", "servers",
    (command) => ({ type: "stdio", ...stdio(command) })),
  jsonClient("cline", "Cline（VS Code 插件）", () => join(appConfig("Code"), "User", "globalStorage", "saoudrizwan.claude-dev"),
    join("settings", "cline_mcp_settings.json")),
];

// tools whose MCP settings live in their own settings page: the person pastes the snippet there
export const MANUAL_CLIENTS = ["Trae", "通义灵码", "CodeBuddy", "Kiro", "其他支持 MCP 的 AI 工具"];

export function snippet(command: string[]): string {
  return JSON.stringify({ mcpServers: { equai: stdio(command) } }, null, 2);
}
