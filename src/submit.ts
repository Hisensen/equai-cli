// Create a task (with an Idempotency-Key, so a retry on the other line cannot charge twice), then wait for it.
import { randomUUID } from "node:crypto";
import { openAsBlob } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { request } from "./client.js";
import { EquaiError } from "./errors.js";
import type { Spend } from "./spend.js";
import { summarize, waitTask } from "./tasks.js";
import { contentType } from "./upload.js";

export interface WaitOptions {
  wait?: boolean;
  waitSeconds?: number;
  outDir?: string;
  onProgress?: (task: any) => void;
}

export async function submit(path: string, body: { form?: FormData; json?: unknown }, spend: Spend, options: WaitOptions) {
  const task = await request("POST", path, {
    ...body,
    headers: { "Idempotency-Key": `cli-${randomUUID()}` },
    retryable: true,
    timeoutMs: 10 * 60_000,
  });
  if (options.wait === false) return { ...(await summarize(task)), ...spend, hint: "已提交，可以调用 equai_task_wait 等待结果" };
  return { ...(await waitTask(task.id, options)), ...spend };
}

// a local file as a multipart part, after checking it exists
export async function appendFile(form: FormData, field: string, path: string, label: string): Promise<void> {
  const full = resolve(path);
  try {
    if (!(await stat(full)).isFile()) throw new Error();
  } catch {
    throw new EquaiError("INVALID_INPUT", `找不到${label}：${path}`);
  }
  form.append(field, await openAsBlob(full, { type: contentType(full) }), basename(full));
}

export function requireType(path: string, kind: "image" | "video" | "audio", label: string): void {
  const type = contentType(path);
  const ok = kind === "audio" ? type.startsWith("audio/") || type === "video/mp4" : type.startsWith(`${kind}/`);
  if (!ok) throw new EquaiError("INVALID_INPUT", `${label}的文件类型不对：${basename(path)}`);
}
