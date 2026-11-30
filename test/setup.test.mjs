// `equai setup` in a throwaway home folder (PATH holds only node, so the real Codex / Claude configs are never touched).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "cli.js");
const appSupport = (home, name) => join(home, "Library", "Application Support", name); // macOS layout

function setup(home, ...args) {
  const done = spawnSync(process.execPath, [cli, "setup", ...args, "--json"], {
    encoding: "utf8",
    env: { HOME: home, PATH: dirname(process.execPath), EQUAI_HOME: join(home, ".equai") },
  });
  return JSON.parse(done.stdout);
}

const read = (path) => JSON.parse(readFileSync(path, "utf8"));

test("registers every AI tool it finds, keeps their other settings, skips the absent ones", { skip: process.platform !== "darwin" }, () => {
  const home = mkdtempSync(join(tmpdir(), "equai-setup-"));
  mkdirSync(join(home, ".cursor"));
  mkdirSync(join(home, ".codeium", "windsurf"), { recursive: true });
  mkdirSync(join(home, ".gemini"));
  writeFileSync(join(home, ".gemini", "settings.json"), JSON.stringify({ theme: "dark", mcpServers: { other: { command: "x" } } }));
  mkdirSync(join(appSupport(home, "Code"), "User"), { recursive: true });
  writeFileSync(join(appSupport(home, "Code"), "User", "mcp.json"), JSON.stringify({ servers: { github: { type: "http", url: "https://x" } } }));
  mkdirSync(join(home, ".qwen"));
  writeFileSync(join(home, ".qwen", "settings.json"), '{\n  // my comment\n  "theme": "light"\n}');

  const result = setup(home);
  const names = result.done.join("\n");
  for (const tool of ["Cursor", "Windsurf", "Gemini CLI", "VS Code"]) assert.match(names, new RegExp(tool));
  assert.doesNotMatch(names, /Claude 桌面版|Cline|Codex/); // not installed here

  const cursor = read(join(home, ".cursor", "mcp.json"));
  assert.equal(cursor.mcpServers.equai.command, process.execPath);
  assert.deepEqual(cursor.mcpServers.equai.args.slice(-1), ["mcp"]);
  assert.ok(existsSync(join(home, ".codeium", "windsurf", "mcp_config.json")));

  const gemini = read(join(home, ".gemini", "settings.json"));
  assert.equal(gemini.theme, "dark"); // the rest of the file is untouched
  assert.ok(gemini.mcpServers.other && gemini.mcpServers.equai);
  assert.ok(existsSync(join(home, ".gemini", "settings.json.equai-backup")));

  const vscode = read(join(appSupport(home, "Code"), "User", "mcp.json"));
  assert.equal(vscode.servers.github.url, "https://x");
  assert.equal(vscode.servers.equai.type, "stdio");

  // a file with comments is not rewritten: the person gets the snippet instead
  assert.match(result.failed.join("\n"), /Qwen Code.*不是标准 JSON/);
  assert.equal(readFileSync(join(home, ".qwen", "settings.json"), "utf8").includes("// my comment"), true);
  assert.match(result.manual.join("\n"), /Trae/);

  // running it again just updates the one entry
  setup(home);
  assert.deepEqual(Object.keys(read(join(home, ".gemini", "settings.json")).mcpServers), ["other", "equai"]);
});

test("one named tool; an absent one is reported, not created", { skip: process.platform !== "darwin" }, () => {
  const home = mkdtempSync(join(tmpdir(), "equai-setup-"));
  mkdirSync(appSupport(home, "Claude"), { recursive: true });
  const desktop = setup(home, "claude-desktop");
  assert.match(desktop.done[0], /Claude 桌面版/);
  assert.ok(read(join(appSupport(home, "Claude"), "claude_desktop_config.json")).mcpServers.equai);

  const absent = setup(home, "cursor");
  assert.match(absent.failed[0], /没有找到/);
  assert.equal(existsSync(join(home, ".cursor")), false);

  const nothing = setup(mkdtempSync(join(tmpdir(), "equai-setup-")));
  assert.match(nothing.failed.join("\n"), /没有找到可以自动配置/);
  assert.ok(nothing.manual[1].includes('"equai"'));
});
