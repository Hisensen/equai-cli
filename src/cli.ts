#!/usr/bin/env node
// equai 命令行。在终端里是给人看的文字；输出被管道或 AI 助手读取时（或加 --json）是 JSON。
import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { intro, loginCheck, loginStart, logout, recharge, status } from "./account.js";
import { setAgent } from "./client.js";
import { EquaiError } from "./errors.js";
import { route } from "./regions.js";
import { listClients, printSnippet, setup } from "./setup.js";
import { cancelTask, getTask, listTasks, summarize, waitTask } from "./tasks.js";
import { VERSION } from "./version.js";
import { createVideo, type Quality } from "./video.js";
import {
  createCommerceRemix, createDigitalHuman, createEnhance, createImageEdit, createLongVideo, createMusic, draftLyrics,
  type RemixRole,
} from "./apps.js";

const HELP = `EQUAI 命令行 ${VERSION} · 让每个人都能用上好的 AI · https://equai.top

  equai status                       登录状态、积分余额、还能做几条视频
  equai login                        在浏览器里登录并授权（密码只在网站上输入）
  equai logout                       本机退出登录
  equai recharge [积分]              打开网站充值页（1 元 = 1 积分）
  equai about                        功能介绍和价格

  equai video "描述" [选项]          生成视频，完成后自动下载
      --quality 720p|1080p|2k        清晰度（默认 720p）
      --duration 5-15                时长秒数（默认 5）
      --ratio 16:9|9:16              横屏 / 竖屏（默认 16:9）
      --image 图片                   首帧图生视频（可加 --last-frame 尾帧）
      --ref 文件                     参考素材，可重复（图片 / 视频 / 音频）
      --yes                          同意超过 5 积分的花费（所有生成命令通用）
      --no-wait                      只提交，不等待结果
      --out 目录                     保存目录（默认 ./equai-output）

  equai long-video "第1段" "第2段" ... [--duration 30] [--quality 720p|1080p] [--ratio 9:16]
                                     长视频：每段约 15 秒，16–60 秒（1080P 最长 30 秒）
  equai remix --video 原视频 [--product 图] [--person 图] [--scene 图] ["补充要求"]
                                     电商复刻：保留原视频镜头，替换商品 / 人物 / 场景
  equai avatar --image 照片 --audio 音频 [--script "文案"]
                                     数字人口播（有文案时按文案朗读，音频作音色参考）
  equai image "描述" [--image 参考图 ...] [--quality standard|2k|4k] [--aspect 4:3] [--count 2]
                                     图片编辑 / 生成
  equai music [--source 原曲] [--style 民谣] [--voice 女声] [--lyrics-file 歌词.txt] ["编曲要求"]
                                     音乐：有原曲是翻唱，没有是原创
  equai lyrics "主题" [--style 流行]  AI 写歌词（免费）
  equai enhance 视频 [--mode enhance|interpolate|desub] [--preset cinema] [--detail 1080p|2k]
                                     视频高清 4K / 60 帧 / 细节增强 / 去字幕

  equai task get|wait|cancel <任务ID>
  equai task list [--status completed]

  equai mcp                          启动 MCP 服务（给 Codex / Claude Code 用）
  equai setup                        自动找到电脑上的 AI 工具，一键装好 EQUAI
                                     （Codex、Claude Code、Claude 桌面版、Cursor、Windsurf、
                                       Gemini CLI、Qwen Code、VS Code、Cline）
  equai setup <工具>                 只装一个，如 equai setup cursor
  equai setup --list                 看支持哪些、这台电脑上装了哪些
  equai setup --print                打印通用配置，粘贴到 Trae 等其他 AI 工具

  通用：--json 输出 JSON
  环境变量：EQUAI_API_KEY  EQUAI_REGION=cn|global  EQUAI_CONFIRM_ABOVE=5`;

const options = {
  json: { type: "boolean" },
  quality: { type: "string" },
  duration: { type: "string" },
  ratio: { type: "string" },
  image: { type: "string", multiple: true },
  video: { type: "string" },
  audio: { type: "string" },
  product: { type: "string", multiple: true },
  person: { type: "string", multiple: true },
  scene: { type: "string", multiple: true },
  script: { type: "string" },
  count: { type: "string" },
  aspect: { type: "string" },
  source: { type: "string" },
  style: { type: "string" },
  voice: { type: "string" },
  "lyrics-file": { type: "string" },
  mode: { type: "string" },
  preset: { type: "string" },
  detail: { type: "string" },
  "last-frame": { type: "string" },
  ref: { type: "string", multiple: true },
  yes: { type: "boolean", short: "y" },
  "no-wait": { type: "boolean" },
  "no-browser": { type: "boolean" },
  out: { type: "string" },
  status: { type: "string" },
  limit: { type: "string" },
  force: { type: "boolean" },
  list: { type: "boolean" },
  print: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

let asJson = !process.stdout.isTTY;

function openBrowser(url: string): void {
  if (!process.stdout.isTTY || process.env.CI) return;
  const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    spawn(command, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  } catch {
    // no browser: the link is printed anyway
  }
}

const say = (line = "") => console.log(line);

function print(value: any, human: (value: any) => void): void {
  if (asJson) console.log(JSON.stringify(value, null, 2));
  else human(value);
}

function showTask(task: any): void {
  const icon = task.status === "completed" ? "✅" : task.status === "failed" || task.status === "cancelled" ? "❌" : "⏳";
  say(`${icon} ${task.id} · ${task.status}${task.progress !== undefined && task.status !== "completed" ? ` · ${task.progress}%` : ""}`);
  if (task.error) say(`   原因：${task.error}`);
  if (task.refund) say(`   ${task.refund}`);
  for (const file of task.files || []) say(`   已保存：${file}`);
  if (task.prompt) say(`   EQUAI 自动优化后的提示词：\n   ${String(task.prompt.optimized_by_equai).replace(/\n/g, "\n   ")}`);
  if (task.charged !== undefined && task.status === "completed") say(`   本次消耗 ${task.charged} 积分${task.balance_after !== undefined ? `，剩余 ${task.balance_after} 积分` : ""}`);
  if (task.ledger && task.status === "completed") say(`   积分明细：${task.ledger}`);
  if (task.hint && task.status !== "completed") say(`   ${task.hint.replace("equai_task_wait", `equai task wait ${task.id}`)}`);
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({ options, allowPositionals: true, strict: true });
  if (values.json) asJson = true;
  const [command, ...rest] = positionals;
  if (values.version) return say(VERSION);
  if (!command || values.help || command === "help") return say(HELP);

  switch (command) {
    case "status":
    case "balance":
    case "whoami": {
      const value = await status();
      return print(value, (s) => {
        if (s.welcome) {
          say(`👋 ${s.welcome.title}  ${s.welcome.vision}`);
          say(`   ${s.welcome.tagline}`);
          if (s.welcome.features?.length) say(`   能做：${s.welcome.features.map((f: any) => f.name).join("、")}`);
          say();
        }
        if (!s.logged_in) {
          say(s.key_invalid ? "登录已失效，请运行 equai login 重新登录" : "还没有登录，运行 equai login 在浏览器里登录（没有账号可以注册）");
        } else {
          say(`账户：${s.username}（${s.account_status === "active" ? "已开通" : s.account_status === "pending" ? "未开通，首次充值后开通" : s.account_status}）`);
          say(`积分：${s.balance}${s.reserved ? `（另有 ${s.reserved} 冻结中）` : ""}`);
          const make = Object.entries(s.can_make || {}).map(([k, v]) => `${k} ${v} 条`).join(" · ");
          if (make) say(`还能做：${make}`);
          if (s.next_action) say(`👉 ${s.next_action.message}${s.next_action.url ? `\n   充值：${s.next_action.url}` : ""}${s.next_action.contact_url ? `\n   联系负责人领取试用：${s.next_action.contact_url}` : ""}`);
          say(`积分明细：${s.links.ledger}`);
        }
        say(`线路：${s.line}`);
      });
    }
    case "login": {
      setAgent("cli");
      const started: any = await loginStart(undefined, values.force);
      if (started.already_logged_in) {
        return print(started, (s) => say(`已登录：${s.username}，积分 ${s.balance}。要换账号请用 equai login --force`));
      }
      if (asJson) return print(started, () => {});
      say("请在浏览器里登录 EQUAI 并授权（没有账号可以先注册）：");
      say(`  ${started.verification_url}`);
      say(`  授权码：${started.user_code}（确认和网页上显示的一致）`);
      if (!values["no-browser"]) openBrowser(started.verification_url);
      say("等待授权中…");
      const done: any = await loginCheck(started.expires_in || 600);
      if (!done.logged_in) return say("还没有收到授权，稍后可以再次运行 equai login");
      say(`✅ 登录成功：${done.username}，积分 ${done.balance}`);
      if (done.next_action) say(`👉 ${done.next_action.message}\n   充值：${done.next_action.url}${done.next_action.contact_url ? `\n   联系负责人领取试用：${done.next_action.contact_url}` : ""}`);
      return;
    }
    case "logout":
      return print(logout(), (s) => say(`${s.message}：${s.url}`));
    case "recharge": {
      const value = await recharge(rest[0] ? Number(rest[0]) : undefined);
      if (!values["no-browser"]) openBrowser(value.url);
      return print(value, (s) => say(`充值页面：${s.url}\n${s.message}`));
    }
    case "about":
    case "pricing": {
      const value = await intro();
      return print(value, (s) => {
        say(`${s.welcome}  ${s.vision}\n${s.tagline}\n`);
        for (const feature of s.features) say(`• ${feature.name}：${feature.description}${feature.access === "web" ? "（网站）" : ""}`);
        say("\n价格（1 元 = 1 积分，失败全额退回）");
        for (const row of s.pricing) say(`  ${row.feature} ${row.option}：${row.points} 积分 / ${row.unit}`);
        say(`\n网站：${s.links?.site || "https://equai.top"}`);
      });
    }
    case "video": {
      setAgent("cli");
      const prompt = rest.join(" ");
      const value = await createVideo({
        prompt,
        quality: values.quality as Quality | undefined,
        duration: values.duration ? Number(values.duration) : undefined,
        ratio: values.ratio as "16:9" | "9:16" | undefined,
        image: values.image?.[0],
        lastFrame: values["last-frame"],
        references: values.ref,
        confirm: values.yes,
        wait: !values["no-wait"],
        outDir: values.out,
        onProgress: asJson ? undefined : (task) => process.stderr.write(`\r⏳ ${task.message || task.status} · ${task.progress ?? 0}%   `),
      });
      if (!asJson) process.stderr.write("\n");
      return print(value, showTask);
    }
    case "long-video":
    case "remix":
    case "avatar":
    case "image":
    case "music":
    case "enhance": {
      setAgent("cli");
      const common = {
        confirm: values.yes, wait: !values["no-wait"], outDir: values.out,
        onProgress: asJson ? undefined : (task: any) => process.stderr.write(`\r⏳ ${task.message || task.status} · ${task.progress ?? 0}%   `),
      };
      const text = rest.join(" ");
      let value;
      if (command === "long-video") {
        value = await createLongVideo({ segments: rest, duration: values.duration ? Number(values.duration) : undefined, quality: values.quality, ratio: values.ratio, ...common });
      } else if (command === "remix") {
        const replacements = (["product", "person", "scene"] as RemixRole[]).flatMap((role) => (values[role] || []).map((image) => ({ image, role })));
        value = await createCommerceRemix({ video: values.video || "", replacements, prompt: text, quality: values.quality, ...common });
      } else if (command === "avatar") {
        value = await createDigitalHuman({ image: values.image?.[0] || "", audio: values.audio || "", script: values.script, ratio: values.ratio, prompt: text, ...common });
      } else if (command === "image") {
        value = await createImageEdit({ prompt: text, images: values.image, quality: values.quality, aspectRatio: values.aspect, count: values.count ? Number(values.count) : undefined, ...common });
      } else if (command === "music") {
        const lyrics = values["lyrics-file"] ? (await import("node:fs")).readFileSync(values["lyrics-file"], "utf8") : undefined;
        value = await createMusic({ source: values.source, style: values.style, voice: values.voice, lyrics, prompt: text, ...common });
      } else {
        value = await createEnhance({ video: rest[0] || values.video || "", mode: values.mode, preset: values.preset, detail: values.detail, ...common });
      }
      if (!asJson) process.stderr.write("\n");
      return print(value, showTask);
    }
    case "lyrics":
      return print(await draftLyrics(rest.join(" "), values.style, values.voice), (s) => say(s.lyrics));
    case "task": {
      const [action, id] = rest;
      if (action === "list") return print(await listTasks(values.status, values.limit ? Number(values.limit) : 20), (s) => {
        if (!s.tasks.length) say("还没有任务");
        for (const t of s.tasks) say(`${t.id}  ${t.status.padEnd(10)} ${String(t.quality).padEnd(6)} ${t.duration}s  ${t.price} 积分  ${t.prompt || ""}`);
      });
      if (!id) throw new EquaiError("INVALID_INPUT", "请提供任务 ID，例如 equai task wait vid_xxx");
      if (action === "get") return print(await summarize(await getTask(id)), showTask);
      if (action === "wait") {
        const value = await waitTask(id, { outDir: values.out, onProgress: asJson ? undefined : (task) => process.stderr.write(`\r⏳ ${task.message || task.status} · ${task.progress ?? 0}%   `) });
        if (!asJson) process.stderr.write("\n");
        return print(value, showTask);
      }
      if (action === "cancel") return print(await cancelTask(id), (s) => say(s.message));
      throw new EquaiError("INVALID_INPUT", "用法：equai task get|wait|cancel <任务ID> 或 equai task list");
    }
    case "mcp": {
      const { serve } = await import("./mcp.js");
      return serve();
    }
    case "setup":
      if (values.list) return print(listClients(), (s) => {
        for (const c of s.automatic) say(`${c.installed ? "✓" : "·"} ${c.id.padEnd(15)} ${c.name}${c.installed ? "" : "（未安装）"}`);
        say(`  另外可以手动配置：${s.manual.join("、")}（equai setup --print）`);
      });
      if (values.print) return print(printSnippet(), (s) => say(`${s.hint}：\n${JSON.stringify(s.config, null, 2)}`));
      return print(await setup(rest[0]), (s) => {
        for (const line of s.done) say(`✓ ${line}`);
        for (const line of s.failed) say(`✗ ${line}`);
        say();
        for (const line of s.manual) say(line);
      });
    case "route": {
      return print(await route(true), (s) => say(`${s.region} ${s.base}${s.latencyMs ? ` (${s.latencyMs}ms)` : ""}`));
    }
    default:
      throw new EquaiError("INVALID_INPUT", `未知命令：${command}，运行 equai help 查看用法`);
  }
}

main().catch((error) => {
  if (error instanceof EquaiError) {
    if (asJson) console.log(JSON.stringify(error.toJSON(), null, 2));
    else {
      console.error(`✗ ${error.message}`);
      const next = error.nextAction;
      if (next) console.error(`👉 ${next.command ? `运行 ${next.command}` : next.message}${next.url ? `：${next.url}` : ""}`);
      if (next?.contact_url) console.error(`👉 联系负责人领取试用：${next.contact_url}`);
      if (error.code === "CONFIRM_REQUIRED") console.error("👉 确认花费的话，加上 --yes 再运行一次");
    }
  } else if ((error as any)?.code?.startsWith?.("ERR_PARSE_ARGS")) {
    console.error(`✗ ${(error as Error).message}\n运行 equai help 查看用法`);
  } else {
    console.error(`✗ ${(error as Error)?.message || error}`);
  }
  process.exitCode = 1;
});
