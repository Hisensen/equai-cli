// 第二批功能：长视频、电商复刻、数字人、图片编辑、音乐、视频高清（4K / 补帧 / 细节增强 / 去字幕）。
// 每个都先估价走 guard（余额、开通、超过确认线先问），再提交、等待、下载。
import { request } from "./client.js";
import { EquaiError } from "./errors.js";
import { blocks15, mediaSeconds } from "./media.js";
import { guard, price, round } from "./spend.js";
import { appendFile, requireType, submit, type WaitOptions } from "./submit.js";

interface Paid extends WaitOptions {
  confirm?: boolean;
}

const oneOf = <T extends string>(value: string | undefined, allowed: readonly T[], fallback: T, label: string): T => {
  const picked = (value || fallback).toLowerCase() as T;
  if (!allowed.includes(picked)) throw new EquaiError("INVALID_INPUT", `${label}只能是 ${allowed.join(" / ")}`);
  return picked;
};

const ratioOf = (value?: string) => {
  const ratio = value || "16:9";
  if (!["16:9", "9:16"].includes(ratio)) throw new EquaiError("INVALID_INPUT", "画面比例只能是 16:9（横屏）或 9:16（竖屏）");
  return ratio;
};

// ---------------------------------------------------------------- 长视频

export interface LongVideoInput extends Paid {
  segments: string[];
  duration?: number;
  quality?: string;
  ratio?: string;
  title?: string;
  seed?: number;
}

export async function createLongVideo(input: LongVideoInput) {
  const quality = oneOf(input.quality, ["720p", "1080p"] as const, "720p", "长视频清晰度");
  const maximum = quality === "1080p" ? 30 : 60;
  const segments = (input.segments || []).map((item) => item.trim()).filter(Boolean);
  if (segments.length < 2) throw new EquaiError("INVALID_INPUT", "长视频至少需要 2 段画面描述（每段约 15 秒）");
  const most = Math.ceil(maximum / 15);
  if (segments.length > most) {
    throw new EquaiError("INVALID_INPUT", `${quality.toUpperCase()} 长视频时长是 16–${maximum} 秒，最多 ${most} 段，现在有 ${segments.length} 段`
      + (quality === "1080p" ? "；可以改用 720P（最长 60 秒、4 段）" : ""));
  }
  const duration = input.duration ?? Math.min(segments.length * 15, maximum);
  if (!Number.isInteger(duration) || duration < 16 || duration > maximum) {
    throw new EquaiError("INVALID_INPUT", `${quality.toUpperCase()} 长视频时长是 16–${maximum} 秒`);
  }
  const needed = Math.ceil(duration / 15);
  if (segments.length !== needed) {
    throw new EquaiError("INVALID_INPUT", `${duration} 秒需要 ${needed} 段描述（每段约 15 秒），现在是 ${segments.length} 段`);
  }
  const per = await price("长视频", quality);
  const spend = await guard(per !== undefined ? round(per * needed) : undefined, `这条 ${duration} 秒 ${quality.toUpperCase()} 长视频（${needed} 段）`, input.confirm);
  const json = {
    duration, ratio: ratioOf(input.ratio), segment_prompts: segments, seed: input.seed ?? 0,
    title: (input.title || segments[0]).slice(0, 100),
  };
  return submit(`/v1/long-videos/${quality}`, { json }, spend, input);
}

// ---------------------------------------------------------------- 电商复刻

export type RemixRole = "product" | "person" | "scene";

export interface CommerceRemixInput extends Paid {
  video: string;
  replacements: { image: string; role: RemixRole }[];
  prompt?: string;
  quality?: string;
  title?: string;
}

export async function createCommerceRemix(input: CommerceRemixInput) {
  const quality = oneOf(input.quality, ["720p", "1080p"] as const, "720p", "电商复刻清晰度");
  if (!input.video) throw new EquaiError("INVALID_INPUT", "请提供要复刻的原视频（5–15 秒）");
  requireType(input.video, "video", "原视频");
  const replacements = input.replacements || [];
  if (!replacements.length) throw new EquaiError("INVALID_INPUT", "请至少提供一张替换图，并说明它替换商品（product）、人物（person）还是场景（scene）");
  for (const item of replacements) {
    if (!["product", "person", "scene"].includes(item.role)) throw new EquaiError("INVALID_INPUT", "替换图的作用只能是 product / person / scene");
    requireType(item.image, "image", "替换图");
  }
  const seconds = await mediaSeconds(input.video);
  if (seconds !== undefined && (seconds < 4.9 || seconds > 15.5)) {
    throw new EquaiError("INVALID_INPUT", `原视频需要 5–15 秒，这个视频约 ${Math.round(seconds)} 秒`);
  }
  const spend = await guard(await price("电商复刻", quality), `这次 ${quality.toUpperCase()} 电商复刻`, input.confirm);
  const form = new FormData();
  form.append("kind", "reference");
  form.append("remix_roles", JSON.stringify(replacements.map((item) => item.role)));
  if (input.prompt?.trim()) form.append("prompt", input.prompt.trim().slice(0, 2000));
  form.append("title", (input.title || "电商复刻").slice(0, 100));
  await appendFile(form, "videos", input.video, "原视频");
  for (const item of replacements) await appendFile(form, "images", item.image, "替换图");
  return submit(`/v1/commerce-remix/${quality}`, { form }, spend, input);
}

// ---------------------------------------------------------------- 数字人

export interface DigitalHumanInput extends Paid {
  image: string;
  audio: string;
  script?: string;
  ratio?: string;
  prompt?: string;
  title?: string;
}

export async function estimateScript(script: string) {
  const quote = await request("POST", "/v1/digital-human/script-estimate", { json: { script }, retryable: true });
  return { ok: true, seconds: quote.seconds, segments: quote.segments, price: quote.price, price_per_15s: quote.price_per_15s };
}

export async function createDigitalHuman(input: DigitalHumanInput) {
  if (!input.image || !input.audio) throw new EquaiError("INVALID_INPUT", "数字人需要一张人物照片和一段音频（文案模式下音频是音色参考）");
  requireType(input.image, "image", "人物照片");
  requireType(input.audio, "audio", "音频");
  const script = input.script?.trim() || "";
  const mode = script ? "text" : "audio";
  // the character limit (280, punctuation not counted) and the audio length are the server's to check: they change
  if (script.length > 1000) throw new EquaiError("INVALID_INPUT", `文案太长了（${script.length} 个字符），最多 280 字（标点不计）`);
  let estimate: number | undefined;
  if (mode === "text") {
    estimate = (await estimateScript(script)).price;
  } else {
    const seconds = await mediaSeconds(input.audio);
    const per = await price("数字人", "音频驱动");
    if (seconds !== undefined && per !== undefined) estimate = round(per * blocks15(seconds));
  }
  const spend = await guard(estimate, mode === "text" ? "这条文案驱动数字人" : "这条数字人", input.confirm);
  const form = new FormData();
  form.append("mode", mode);
  form.append("ratio", ratioOf(input.ratio));
  if (script) form.append("script", script);
  if (input.prompt?.trim()) form.append("prompt", input.prompt.trim());
  form.append("title", (input.title || "数字人").slice(0, 100));
  await appendFile(form, "image", input.image, "人物照片");
  await appendFile(form, "audio", input.audio, "音频");
  return submit("/v1/digital-human/720p", { form }, spend, input);
}

// ---------------------------------------------------------------- 图片编辑

export const ASPECT_RATIOS = ["auto", "1:1", "3:2", "2:3", "4:3", "3:4", "4:5", "5:4", "16:9", "9:16", "21:9", "9:21"] as const;

export interface ImageEditInput extends Paid {
  prompt: string;
  images?: string[];
  quality?: string;
  aspectRatio?: string;
  count?: number;
}

export async function createImageEdit(input: ImageEditInput) {
  const prompt = (input.prompt || "").trim();
  if (!prompt) throw new EquaiError("INVALID_INPUT", "请描述要怎么改，或要生成什么图片");
  const quality = oneOf(input.quality, ["standard", "2k", "4k"] as const, "standard", "图片清晰度");
  const aspect = input.aspectRatio || "auto";
  if (!(ASPECT_RATIOS as readonly string[]).includes(aspect)) throw new EquaiError("INVALID_INPUT", `图片比例只能是 ${ASPECT_RATIOS.join(" / ")}`);
  const count = input.count ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > 20) throw new EquaiError("INVALID_INPUT", "一次生成 1–20 张");
  const images = input.images || [];
  if (images.length > 10) throw new EquaiError("INVALID_INPUT", "参考图最多 10 张");
  for (const image of images) requireType(image, "image", "参考图");
  const per = await price("图片编辑", quality === "standard" ? "标准" : quality);
  const spend = await guard(per !== undefined ? round(per * count) : undefined, `这次 ${count} 张${quality === "standard" ? "" : ` ${quality.toUpperCase()}`} 图片`, input.confirm);
  const form = new FormData();
  form.append("prompt", prompt);
  form.append("model", quality);
  form.append("aspect_ratio", aspect);
  form.append("count", String(count));
  for (const image of images) await appendFile(form, "images", image, "参考图");
  return submit("/v1/image-edits", { form }, spend, input);
}

// ---------------------------------------------------------------- 音乐

export const VOICES = ["男声", "女声", "无人声", "不指定"] as const;

export interface MusicInput extends Paid {
  source?: string;
  style?: string;
  voice?: string;
  lyrics?: string;
  prompt?: string;
  title?: string;
}

export async function draftLyrics(theme: string, style?: string, voice?: string) {
  if (!theme?.trim()) throw new EquaiError("INVALID_INPUT", "请说说这首歌的主题");
  const result = await request("POST", "/v1/music/lyrics", { json: { theme: theme.trim().slice(0, 500), style: style || "流行", voice: voice || "不指定" }, retryable: true });
  return { ok: true, lyrics: result.lyrics, hint: "这是免费的 AI 歌词草稿，可以修改后用 equai_music_create 的 lyrics 生成" };
}

export async function createMusic(input: MusicInput) {
  const voice = input.voice || "不指定";
  if (!(VOICES as readonly string[]).includes(voice)) throw new EquaiError("INVALID_INPUT", `人声只能是 ${VOICES.join(" / ")}`);
  const style = (input.style || "流行").trim();
  const lyrics = input.lyrics?.trim() || "";
  const instrumental = voice === "无人声" || style === "纯器乐";
  const mode = input.source ? "cover" : "generate";
  if (mode === "cover") {
    if (!/\.(mp3|wav|mp4|m4a|flac)$/i.test(input.source!)) throw new EquaiError("INVALID_INPUT", "原曲请用 MP3、WAV、M4A、FLAC 或 MP4");
  } else if (!lyrics && !instrumental) {
    throw new EquaiError("INVALID_INPUT", "原创歌曲需要歌词（可以先用 equai_music_lyrics 免费写一版），或者选择无人声 / 纯器乐");
  }
  const spend = await guard(await price("音乐", "翻唱 / 原创"), mode === "cover" ? "这首翻唱" : "这首原创歌曲", input.confirm);
  const form = new FormData();
  form.append("mode", mode);
  form.append("style", style);
  form.append("voice", voice);
  if (lyrics) form.append("lyrics", lyrics);
  if (input.prompt?.trim()) form.append("prompt", input.prompt.trim());
  if (input.title?.trim()) form.append("title", input.title.trim().slice(0, 100));
  if (input.source) await appendFile(form, "source", input.source, "原曲");
  return submit("/v1/music", { form }, spend, input);
}

// ---------------------------------------------------------------- 视频高清 / 去字幕

export type EnhanceMode = "enhance" | "interpolate" | "desub";

export interface EnhanceInput extends Paid {
  video: string;
  mode?: string;
  preset?: string;
  detail?: string;
  title?: string;
}

const ENHANCE_LABEL: Record<EnhanceMode, string> = { enhance: "4K + 60 帧", interpolate: "只补到 60 帧", desub: "去字幕" };

export async function createEnhance(input: EnhanceInput) {
  if (!input.video) throw new EquaiError("INVALID_INPUT", "请提供要处理的视频");
  requireType(input.video, "video", "视频");
  const mode = oneOf(input.mode, ["enhance", "interpolate", "desub"] as const, "enhance", "处理方式");
  const preset = oneOf(input.preset, ["default", "natural", "cinema"] as const, "default", "画面风格");
  const detail = input.detail ? oneOf(input.detail, ["1080p", "2k"] as const, "1080p", "细节增强档位") : "";
  if (detail && mode !== "enhance") throw new EquaiError("INVALID_INPUT", "细节增强只能和 4K + 60 帧（enhance）一起用");
  const seconds = await mediaSeconds(input.video);
  if (seconds !== undefined) {
    if (seconds > 60.5) throw new EquaiError("INVALID_INPUT", `视频最长 60 秒，这个视频约 ${Math.round(seconds)} 秒`);
    if (detail && (seconds < 3.9 || seconds > 15.5)) throw new EquaiError("INVALID_INPUT", `细节增强需要 4–15 秒的视频，这个视频约 ${Math.round(seconds)} 秒`);
  }
  let estimate: number | undefined;
  if (detail) {
    estimate = await price("画质增强", `细节增强 ${detail}`);
  } else if (seconds !== undefined) {
    const per = mode === "desub" ? await price("去字幕", "原分辨率") : await price("画质增强", ENHANCE_LABEL[mode]);
    if (per !== undefined) estimate = round(per * blocks15(seconds));
  }
  const label = detail ? `细节增强 ${detail.toUpperCase()}` : ENHANCE_LABEL[mode];
  const spend = await guard(estimate, `这次${label}`, input.confirm);
  const form = new FormData();
  if (mode === "enhance") form.append("preset", preset);
  if (detail) form.append("detail", detail);
  form.append("title", (input.title || label).slice(0, 100));
  await appendFile(form, "videos", input.video, "视频");
  return submit(`/v1/dlss5/${mode}`, { form }, spend, input);
}
