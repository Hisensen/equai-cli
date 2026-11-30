// Media duration for price estimates, read from the file header: MP4 / MOV / M4A (mvhd) and WAV.
// Other formats return undefined and the server's own check decides the price.
import { open } from "node:fs/promises";
import { extname } from "node:path";

async function mp4Seconds(path: string): Promise<number | undefined> {
  const handle = await open(path, "r");
  try {
    const { size } = await handle.stat();
    const header = Buffer.alloc(16);
    // walk the top-level boxes to moov (it may sit at the end of the file), then moov's children to mvhd
    const find = async (start: number, end: number, type: string): Promise<[number, number] | undefined> => {
      let at = start;
      while (at + 8 <= end) {
        await handle.read(header, 0, 16, at);
        let length = header.readUInt32BE(0);
        let body = 8;
        if (length === 1) {
          length = Number(header.readBigUInt64BE(8));
          body = 16;
        } else if (length === 0) {
          length = end - at;
        }
        if (length < 8) return undefined;
        if (header.toString("latin1", 4, 8) === type) return [at + body, at + length];
        at += length;
      }
      return undefined;
    };
    const moov = await find(0, size, "moov");
    if (!moov) return undefined;
    const mvhd = await find(moov[0], moov[1], "mvhd");
    if (!mvhd) return undefined;
    const box = Buffer.alloc(32);
    await handle.read(box, 0, 32, mvhd[0]);
    const v1 = box[0] === 1;
    const scale = v1 ? box.readUInt32BE(20) : box.readUInt32BE(12);
    const units = v1 ? Number(box.readBigUInt64BE(24)) : box.readUInt32BE(16);
    return scale ? units / scale : undefined;
  } finally {
    await handle.close();
  }
}

async function wavSeconds(path: string): Promise<number | undefined> {
  const handle = await open(path, "r");
  try {
    const head = Buffer.alloc(4096);
    const { bytesRead } = await handle.read(head, 0, 4096, 0);
    if (head.toString("latin1", 0, 4) !== "RIFF" || head.toString("latin1", 8, 12) !== "WAVE") return undefined;
    let byteRate = 0;
    for (let at = 12; at + 8 <= bytesRead;) {
      const id = head.toString("latin1", at, at + 4);
      const length = head.readUInt32LE(at + 4);
      if (id === "fmt ") byteRate = head.readUInt32LE(at + 16);
      if (id === "data") return byteRate ? length / byteRate : undefined;
      at += 8 + length + (length % 2);
    }
    return undefined;
  } finally {
    await handle.close();
  }
}

export async function mediaSeconds(path: string): Promise<number | undefined> {
  const ext = extname(path).toLowerCase();
  try {
    if ([".mp4", ".m4v", ".mov", ".m4a", ".qt"].includes(ext)) return await mp4Seconds(path);
    if (ext === ".wav") return await wavSeconds(path);
  } catch {
    // unreadable header: no estimate
  }
  return undefined;
}

// billed per started 15 s (a 40 s video is 3 blocks)
export const blocks15 = (seconds: number) => Math.max(1, Math.ceil((seconds - 0.1) / 15));
