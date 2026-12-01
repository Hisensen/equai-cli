// Offline checks: `npm test`. The full flow against a local equai-api is test/e2e_local.py.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.EQUAI_HOME = mkdtempSync(join(tmpdir(), "equai-unit-"));
process.env.EQUAI_BASE_URL = "http://127.0.0.1:9"; // nothing listens: no test may reach the network

const { fromResponse } = await import("../dist/errors.js");
const { suggestTopUp, links } = await import("../dist/regions.js");
const { confirmAbove, createVideo } = await import("../dist/video.js");
const { referenceField } = await import("../dist/upload.js");

test("HTTP errors become stable codes with the next step on equai.top", () => {
  assert.equal(fromResponse(401, { detail: "x" }, false).code, "NOT_LOGGED_IN");
  assert.equal(fromResponse(401, { detail: "x" }, true).code, "KEY_INVALID");
  const poor = fromResponse(402, { detail: "积分不足" }, true);
  assert.equal(poor.code, "INSUFFICIENT_BALANCE");
  assert.match(poor.nextAction.url, /^https:\/\/equai\.top\/#recharge/);
  const pending = fromResponse(403, { detail: "账户未启用或已暂停" }, true);
  assert.equal(pending.code, "ACCOUNT_PENDING");
  assert.match(pending.nextAction.message, /联系负责人免费领取试用积分/);
  assert.equal(pending.nextAction.contact_url, "https://equai.top/#contact");
  assert.equal(fromResponse(422, { detail: [{ msg: "duration 只能是 5–15 秒之间的整数" }] }, true).message, "duration 只能是 5–15 秒之间的整数");
});

test("top-up suggestions round up to a sensible amount", () => {
  assert.equal(suggestTopUp(1), 10);
  assert.equal(suggestTopUp(12), 20);
  assert.equal(suggestTopUp(4200), 5000);
  assert.equal(links.recharge(20), "https://equai.top/#recharge?points=20");
});

test("spending above 5 points needs confirmation unless configured", () => {
  delete process.env.EQUAI_CONFIRM_ABOVE;
  assert.equal(confirmAbove(), 5);
  process.env.EQUAI_CONFIRM_ABOVE = "0";
  assert.equal(confirmAbove(), 0);
  process.env.EQUAI_CONFIRM_ABOVE = "abc";
  assert.equal(confirmAbove(), 5);
  delete process.env.EQUAI_CONFIRM_ABOVE;
});

test("reference files are sorted by type", () => {
  assert.equal(referenceField("a.PNG"), "images");
  assert.equal(referenceField("clip.mov"), "videos");
  assert.equal(referenceField("voice.mp3"), "audios");
  assert.throws(() => referenceField("notes.txt"), { code: "INVALID_INPUT" });
});

test("bad video input is refused before any request", async () => {
  await assert.rejects(createVideo({ prompt: "x", quality: "4k" }), { code: "INVALID_INPUT" });
  await assert.rejects(createVideo({ prompt: "x", duration: 20 }), { code: "INVALID_INPUT" });
  await assert.rejects(createVideo({ prompt: "x", ratio: "1:1" }), { code: "INVALID_INPUT" });
  await assert.rejects(createVideo({ prompt: "x", image: "a.png", references: ["b.png"] }), { code: "INVALID_INPUT" });
  await assert.rejects(createVideo({ prompt: "x", lastFrame: "b.png" }), { code: "INVALID_INPUT" });
  await assert.rejects(createVideo({ prompt: "" }), { code: "INVALID_INPUT" });
});

const { mediaSeconds, blocks15 } = await import("../dist/media.js");
const apps = await import("../dist/apps.js");
const { writeFileSync } = await import("node:fs");

test("durations are read from WAV and MP4 headers for price estimates", async () => {
  const dir = mkdtempSync(join(tmpdir(), "equai-media-"));
  // 2 s of 8 kHz mono 16-bit WAV
  const data = Buffer.alloc(32000);
  const wav = Buffer.alloc(44);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + data.length, 4); wav.write("WAVE", 8);
  wav.write("fmt ", 12); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(data.length, 40);
  writeFileSync(join(dir, "a.wav"), Buffer.concat([wav, data]));
  assert.equal(await mediaSeconds(join(dir, "a.wav")), 2);
  // ftyp + moov(mvhd v0: timescale 1000, duration 8500)
  const mvhd = Buffer.alloc(108); mvhd.writeUInt32BE(108, 0); mvhd.write("mvhd", 4); mvhd.writeUInt32BE(1000, 20); mvhd.writeUInt32BE(8500, 24);
  const moov = Buffer.concat([Buffer.from([0, 0, 0, 116]), Buffer.from("moov"), mvhd]);
  const ftyp = Buffer.concat([Buffer.from([0, 0, 0, 16]), Buffer.from("ftypisom"), Buffer.alloc(4)]);
  writeFileSync(join(dir, "a.mp4"), Buffer.concat([ftyp, moov]));
  assert.equal(await mediaSeconds(join(dir, "a.mp4")), 8.5);
  assert.equal(await mediaSeconds(join(dir, "missing.mp3")), undefined);
  assert.deepEqual([blocks15(8), blocks15(15), blocks15(40)], [1, 1, 3]);
});

test("second-batch input is checked before any request", async () => {
  await assert.rejects(apps.createLongVideo({ segments: ["一段"] }), { code: "INVALID_INPUT" });
  await assert.rejects(apps.createLongVideo({ segments: ["一", "二", "三"], duration: 20 }), /需要 2 段/);
  await assert.rejects(apps.createLongVideo({ segments: ["一", "二", "三"], quality: "1080p" }), /16–30 秒/);
  await assert.rejects(apps.createCommerceRemix({ video: "a.mp4", replacements: [] }), { code: "INVALID_INPUT" });
  await assert.rejects(apps.createCommerceRemix({ video: "a.png", replacements: [{ image: "b.png", role: "product" }] }), /原视频/);
  await assert.rejects(apps.createDigitalHuman({ image: "a.png", audio: "b.mp3", script: "字".repeat(1001) }), /280 字/);
  await assert.rejects(apps.createImageEdit({ prompt: "x", count: 21 }), { code: "INVALID_INPUT" });
  await assert.rejects(apps.createImageEdit({ prompt: "x", aspectRatio: "7:3" }), { code: "INVALID_INPUT" });
  await assert.rejects(apps.createMusic({ style: "民谣", voice: "女声" }), /equai_music_lyrics/);
  await assert.rejects(apps.createMusic({ source: "song.ogg" }), { code: "INVALID_INPUT" });
  await assert.rejects(apps.createEnhance({ video: "a.mp4", mode: "desub", detail: "1080p" }), /细节增强/);
  await assert.rejects(apps.createEnhance({ video: "a.mp4", preset: "vivid" }), { code: "INVALID_INPUT" });
});

test("the version the tool reports matches package.json", async () => {
  const { VERSION } = await import("../dist/version.js");
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(VERSION, version);
});
