// 视频生成：文生 / 首尾帧 / 多参考，720P–2K，5–15 秒。描述原样交给 EQUAI，由服务端自动优化。
import { EquaiError } from "./errors.js";
import { guard, price } from "./spend.js";
import { submit, type WaitOptions } from "./submit.js";
import { attachFiles, referenceField, type LocalFile } from "./upload.js";

export { confirmAbove } from "./spend.js";

export type Quality = "720p" | "1080p" | "2k";

export interface VideoInput extends WaitOptions {
  prompt: string;
  quality?: Quality;
  duration?: number;
  ratio?: "16:9" | "9:16";
  image?: string;
  lastFrame?: string;
  references?: string[];
  seed?: number;
  confirm?: boolean;
}

function plan(input: VideoInput): { kind: string; files: LocalFile[] } {
  const references = input.references || [];
  if (input.image && references.length) {
    throw new EquaiError("INVALID_INPUT", "首帧图（image）和参考素材（references）不能同时使用，请二选一");
  }
  if (input.lastFrame && !input.image) throw new EquaiError("INVALID_INPUT", "使用尾帧时必须同时提供首帧图");
  if (input.image) {
    const files: LocalFile[] = [{ field: "first_frame", path: input.image }];
    if (input.lastFrame) files.push({ field: "last_frame", path: input.lastFrame });
    return { kind: "image", files };
  }
  if (references.length) {
    const files = references.map((path) => ({ field: referenceField(path), path }));
    const count = (field: string) => files.filter((file) => file.field === field).length;
    if (files.length > 12 || count("images") > 9 || count("videos") > 3 || count("audios") > 3) {
      throw new EquaiError("INVALID_INPUT", "参考素材最多 12 个：图片 ≤ 9、视频 ≤ 3、音频 ≤ 3");
    }
    return { kind: "reference", files };
  }
  return { kind: "text", files: [] };
}

export async function createVideo(input: VideoInput) {
  const quality = (input.quality || "720p").toLowerCase() as Quality;
  if (!["720p", "1080p", "2k"].includes(quality)) throw new EquaiError("INVALID_INPUT", "清晰度只能是 720p、1080p 或 2k");
  const duration = input.duration ?? 5;
  if (!Number.isInteger(duration) || duration < 5 || duration > 15) throw new EquaiError("INVALID_INPUT", "时长只能是 5–15 秒的整数");
  const ratio = input.ratio || "16:9";
  if (!["16:9", "9:16"].includes(ratio)) throw new EquaiError("INVALID_INPUT", "画面比例只能是 16:9（横屏）或 9:16（竖屏）");
  const prompt = (input.prompt || "").trim();
  const { kind, files } = plan(input);
  if (!prompt && kind === "text") throw new EquaiError("INVALID_INPUT", "请描述想要的画面");

  const spend = await guard(await price("视频生成", quality), `这次 ${quality.toUpperCase()} ${duration} 秒视频`, input.confirm);
  const form = new FormData();
  form.append("kind", kind);
  form.append("prompt", prompt);
  form.append("duration", String(duration));
  form.append("ratio", ratio);
  form.append("title", prompt.slice(0, 40) || "EQUAI CLI");
  if (input.seed !== undefined) form.append("seed", String(input.seed));
  await attachFiles(form, kind, files);
  return submit(`/v1/videos/${quality}`, { form }, spend, input);
}
