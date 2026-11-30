// 任务：查询、等待完成、自动下载到本地（服务器只保留 48–72 小时）、取消。所有功能的任务都用同一套查询，
// 音乐（mus_）走自己的地址，它的下载链接要带 API Key。
import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { me } from "./account.js";
import { request } from "./client.js";
import { apiKey } from "./config.js";
import { EquaiError } from "./errors.js";
import { links, REGIONS, route } from "./regions.js";

const ACTIVE = new Set(["queued", "dispatching", "running", "music_queued", "music_dispatching", "music_running", "awaiting_lyrics"]);

export const isActive = (task: any) => ACTIVE.has(task.status);

const taskPath = (id: string) => (id.startsWith("mus_") ? `/v1/music/tasks/${encodeURIComponent(id)}` : `/v1/videos/${encodeURIComponent(id)}`);

export async function getTask(id: string): Promise<any> {
  return request("GET", taskPath(id));
}

export async function listTasks(status?: string, limit = 20) {
  const query = new URLSearchParams({ limit: String(Math.min(Math.max(limit, 1), 100)) });
  if (status) query.set("status", status);
  const result = await request("GET", `/v1/videos?${query}`);
  return {
    ok: true,
    tasks: ((result.items || []) as any[]).map((task) => ({
      id: task.id, tool: task.tool, status: task.status, quality: task.quality, duration: task.duration, ratio: task.ratio,
      price: task.price, charged: task.charged, prompt: task.prompt_preview, created_at: task.created_at,
    })),
    console: links.console(),
  };
}

export async function cancelTask(id: string) {
  const result = await request("POST", `/v1/videos/${encodeURIComponent(id)}/cancel`, { retryable: true });
  return { ok: true, id, status: result.status || "cancelled", charged: result.charged, message: "已取消。注意：任务已经开始运行后再取消，仍会按次扣费" };
}

async function download(task: any, dir: string): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  const base = (await route()).base;
  const ours = new Set([new URL(base).origin, ...Object.values(REGIONS).map((url) => new URL(url).origin)]);
  const saved: string[] = [];
  for (const artifact of task.artifacts || []) {
    if (!artifact.download_url) continue;
    const url = new URL(artifact.download_url, base);
    // signed links need nothing; our own /v1/... download routes (music) need the key, and only they get it
    const key = apiKey();
    const headers: Record<string, string> = ours.has(url.origin) && url.pathname.startsWith("/v1/") && key ? { Authorization: `Bearer ${key}` } : {};
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(30 * 60_000) });
    if (!response.ok || !response.body) throw new EquaiError("NETWORK", `下载作品失败（HTTP ${response.status}），可以稍后用 equai_task_wait 重新下载`);
    const name = String(artifact.name || "output").replace(/[\\/]/g, "_");
    const path = join(dir, `${task.id}-${name}`);
    await pipeline(Readable.fromWeb(response.body as any), createWriteStream(path));
    saved.push(path);
  }
  return saved;
}

// what to suggest after a result, by the kind of work (task.tool)
const NEXT_STEPS: Record<string, string[]> = {
  video: ["用 equai_video_enhance 放大到 4K、补到 60 帧", "用 equai_music_create 配一首背景音乐", "换一个镜头描述、时长或画面比例再生成一版"],
  long_video: ["用 equai_video_enhance 放大到 4K、补到 60 帧", "用 equai_music_create 配一首背景音乐"],
  commerce_remix: ["换一张商品图或人物图再复刻一版", "用 equai_video_enhance 放大到 4K"],
  digital_human: ["换一段文案或音色再做一条", "用 equai_video_enhance 放大到 4K"],
  image_edit: ["用 equai_video_create 把这张图做成视频（image 参数）", "换个描述再改一版"],
  music: ["换一种风格或人声再生成一版", "把这首歌配到视频里"],
};

function nextSteps(task: any): string[] {
  const tool = String(task.tool || task.kind || "video");
  if (tool.startsWith("dlss5") || tool === "video_desub") return ["把处理好的视频继续用来配乐或剪辑"];
  return NEXT_STEPS[tool] || NEXT_STEPS[task.kind === "music" ? "music" : "video"];
}

export async function summarize(task: any, files: string[] = []) {
  const done = task.status === "completed";
  const failed = !done && !isActive(task);
  const view: Record<string, unknown> = {
    ok: true,
    id: task.id,
    tool: task.tool,
    status: task.status,
    progress: task.progress,
    message: task.message,
    quality: task.quality,
    duration: task.duration,
    price: task.price,
    charged: task.charged,
  };
  if (files.length) view.files = files;
  if (task.processed_prompt && task.processed_prompt !== task.original_prompt) {
    view.prompt = { yours: task.original_prompt, optimized_by_equai: task.processed_prompt };
  }
  if (task.lyrics) view.lyrics = task.lyrics;
  if (failed) {
    view.error = task.error || task.message;
    view.refund = Number(task.charged) === 0 ? "这次没有扣积分（失败自动全额退回）" : undefined;
  }
  if (done || failed) {
    try {
      view.balance_after = (await me()).balance;
    } catch {
      // balance is a nicety here
    }
    view.ledger = links.ledger();
  }
  if (done) view.next_steps = nextSteps(task);
  if (isActive(task)) view.hint = "还在处理中，可以调用 equai_task_wait 继续等待";
  return view;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitTask(
  id: string,
  options: { waitSeconds?: number; outDir?: string; download?: boolean; onProgress?: (task: any) => void } = {},
) {
  const deadline = Date.now() + (options.waitSeconds ?? 600) * 1000;
  let task = await getTask(id);
  while (isActive(task) && Date.now() < deadline) {
    options.onProgress?.(task);
    await sleep(Math.min(5000, Math.max(0, deadline - Date.now())));
    task = await getTask(id);
  }
  let files: string[] = [];
  if (task.status === "completed" && options.download !== false) {
    if (task.output_expired) return { ...(await summarize(task)), message: "作品已过保留期，服务器上已删除" };
    files = await download(task, resolve(options.outDir || "equai-output"));
  }
  return summarize(task, files);
}
