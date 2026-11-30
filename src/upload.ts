// Local files -> the task form. Direct upload when the server offers it (presign, PUT in chunks, then direct_assets),
// otherwise the files go in the multipart form itself, as the API accepts both.
import { openAsBlob } from "node:fs";
import { open, stat } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import { request } from "./client.js";
import { EquaiError } from "./errors.js";

export type MediaField = "first_frame" | "last_frame" | "images" | "videos" | "audios";

export interface LocalFile {
  field: MediaField;
  path: string;
}

const TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".bmp": "image/bmp", ".heic": "image/heic", ".heif": "image/heif", ".tif": "image/tiff", ".tiff": "image/tiff",
  ".mp4": "video/mp4", ".m4v": "video/x-m4v", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".aac": "audio/aac",
  ".flac": "audio/flac", ".ogg": "audio/ogg",
};

export function contentType(path: string): string {
  return TYPES[extname(path).toLowerCase()] || "application/octet-stream";
}

// a reference file goes to images / videos / audios by its extension
export function referenceField(path: string): MediaField {
  const type = contentType(path);
  if (type.startsWith("image/")) return "images";
  if (type.startsWith("video/")) return "videos";
  if (type.startsWith("audio/")) return "audios";
  throw new EquaiError("INVALID_INPUT", `无法识别参考素材类型：${basename(path)}（支持图片、视频、音频）`);
}

async function putFile(grant: any, path: string, size: number): Promise<void> {
  const target = new URL(grant.upload_url);
  if (target.protocol !== "https:" && !process.env.EQUAI_BASE_URL) {
    throw new EquaiError("SERVICE_UNAVAILABLE", "素材上传地址不安全，已停止上传");
  }
  const chunk = Number(grant.chunk_bytes || 0);
  const parts = chunk && size > chunk ? Math.ceil(size / chunk) : 1;
  const handle = await open(path, "r");
  try {
    const sendPart = async (index: number) => {
      const start = parts === 1 ? 0 : index * chunk;
      const length = parts === 1 ? size : Math.min(chunk, size - start);
      const body = Buffer.alloc(length);
      await handle.read(body, 0, length, start);
      const url = parts === 1 ? grant.upload_url : `${grant.upload_url}${grant.upload_url.includes("?") ? "&" : "?"}part=${index}&parts=${parts}`;
      let last: unknown;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const response = await fetch(url, { method: "PUT", headers: { "Content-Type": grant.content_type }, body, signal: AbortSignal.timeout(20 * 60_000) });
          if (response.ok) return;
          last = new Error(`HTTP ${response.status}`);
        } catch (error) {
          last = error;
        }
        await new Promise((done) => setTimeout(done, 700 * 2 ** attempt));
      }
      throw new EquaiError("NETWORK", `素材上传失败：${basename(path)}（${(last as Error)?.message || "网络错误"}）`);
    };
    const parallel = Math.max(1, Math.min(4, Number(grant.parallelism || 1)));
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(parallel, parts) }, async () => {
      while (cursor < parts) await sendPart(cursor++);
    }));
  } finally {
    await handle.close();
  }
}

export async function attachFiles(form: FormData, kind: string, files: LocalFile[]): Promise<void> {
  if (!files.length) return;
  const items = [];
  for (const file of files) {
    const path = resolve(file.path);
    let info;
    try {
      info = await stat(path);
    } catch {
      throw new EquaiError("INVALID_INPUT", `找不到文件：${file.path}`);
    }
    if (!info.isFile()) throw new EquaiError("INVALID_INPUT", `不是文件：${file.path}`);
    items.push({ ...file, path, size: info.size, filename: basename(path), type: contentType(path) });
  }
  const total = items.reduce((sum, item) => sum + item.size, 0);
  if (total > 512 * 1024 * 1024) throw new EquaiError("INVALID_INPUT", "单次素材合计不能超过 512MB");

  const granted = await request("POST", "/v1/uploads/presign", {
    json: { kind, files: items.map((item) => ({ field: item.field, filename: item.filename, content_type: item.type, size_bytes: item.size })) },
  });
  if (granted.enabled && Array.isArray(granted.items) && granted.items.length === items.length) {
    for (let index = 0; index < items.length; index++) await putFile(granted.items[index], items[index].path, items[index].size);
    form.append("direct_assets", JSON.stringify(granted.items.map(({ upload_url, ...rest }: any) => rest)));
    return;
  }
  for (const item of items) {
    const blob = await openAsBlob(item.path, { type: item.type });
    form.append(item.field, blob, item.filename);
  }
}
