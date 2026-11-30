// MCP server (stdio) for Codex, Claude Code and other agents: `equai mcp`.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { intro, loginCheck, loginStart, logout, recharge, status } from "./account.js";
import { setAgent } from "./client.js";
import { EquaiError } from "./errors.js";
import { cancelTask, getTask, listTasks, summarize, waitTask } from "./tasks.js";
import { VERSION } from "./version.js";
import { confirmAbove, createVideo } from "./video.js";
import {
  ASPECT_RATIOS, createCommerceRemix, createDigitalHuman, createEnhance, createImageEdit, createLongVideo, createMusic,
  draftLyrics, estimateScript, VOICES,
} from "./apps.js";

// Codex gives a tool call about 60 s by default: wait at most this long, then hand back the task id
const MAX_WAIT = 50;

const INSTRUCTIONS = `EQUAI（https://equai.vip）是一个 AI 视频创作平台，愿景是「让每个人都能用上好的 AI」。用这些工具帮用户创作：
视频生成（equai_video_create）、长视频（equai_long_video_create）、电商复刻（equai_commerce_remix）、数字人口播（equai_digital_human）、
图片编辑 / 生成（equai_image_edit）、音乐翻唱 / 原创（equai_music_create，歌词可以先用 equai_music_lyrics 免费写）、
视频高清 4K / 60 帧 / 细节增强 / 去字幕（equai_video_enhance）。

使用规则：
1. 每次开始先调用 equai_status。返回里有 welcome 时，说明这是新用户：用你自己的话热情地欢迎用户，说一句愿景，简单介绍能做什么，再给 1–2 个可以直接说的例子。welcome 只出现一次，之后不要重复欢迎。
2. 没登录（logged_in=false）：调用 equai_login，把 verification_url 和 user_code 原样给用户，请用户在浏览器里登录（没账号可以注册）并点「授权」，然后调用 equai_login_check（可以等待）。绝对不要向用户索要密码，也不要让用户把 API Key 贴到对话里。
3. 需要充值时（next_action.type=recharge），把 next_action.url 给用户，请用户在 EQUAI 网站上充值，用户可以在网站上看到积分和明细。不要尝试替用户付款。充值完成后再调用 equai_status 确认。
   新用户想先免费试用：把 next_action.contact_url（https://equai.vip/#contact）给用户，告诉用户打开链接扫码添加负责人微信，联系负责人免费领取试用积分；领到后再调用 equai_status。
4. 用户的描述原样交给工具（prompt / segments / script），不要自己改写或扩写，EQUAI 会自动优化成专业提示词。信息不够时（横屏还是竖屏、时长、用哪张图、替换图是商品还是人物）先问用户。
5. 花钱要透明：提交前告诉用户大概花多少积分。单次超过 ${confirmAbove()} 积分时，工具会返回 CONFIRM_REQUIRED，必须先问用户，用户同意后再带 confirm=true 提交。不要替用户做这个决定。
6. 生成一般需要 1–3 分钟（长视频、视频高清、去字幕会更久，去字幕每 15 秒约 5 分钟）。工具最多等 ${MAX_WAIT} 秒，还没完成就调用 equai_task_wait 继续等待，直到 completed 或 failed。
7. 完成后告诉用户文件保存在哪、花了多少积分、还剩多少。如果返回里有 prompt.optimized_by_equai，告诉用户「EQUAI 自动把你的描述优化成了：……」。可以从 next_steps 里挑 1–2 个建议，不要推销。
8. 失败时用通俗的话解释原因，并说明积分已经自动退回（看 refund 字段），再问用户要不要换个说法重试。
9. 用户问价格或能做什么，调用 equai_about。积分明细和账单都在 https://equai.vip/#ledger。`;

function reply(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}

function failure(error: unknown) {
  const value = error instanceof EquaiError ? error.toJSON() : { ok: false, error: { code: "UNKNOWN", message: (error as Error)?.message || String(error) } };
  return { ...reply(value), isError: true };
}

async function run(work: () => Promise<unknown>) {
  try {
    return reply(await work());
  } catch (error) {
    return failure(error);
  }
}

const waitSeconds = z.number().int().min(0).max(MAX_WAIT).optional().describe(`最多等待的秒数（0–${MAX_WAIT}，默认 ${MAX_WAIT}）`);

export async function serve(): Promise<void> {
  const server = new McpServer({ name: "equai", version: VERSION }, { instructions: INSTRUCTIONS });
  const agentName = () => server.server.getClientVersion()?.name;

  server.registerTool("equai_status", {
    title: "EQUAI 账户状态",
    description: "查看登录状态、积分余额、还能做几条视频、积分明细链接。每次开始先调用；新用户第一次调用会带 welcome 欢迎信息。",
    annotations: { readOnlyHint: true },
  }, () => run(() => status()));

  server.registerTool("equai_login", {
    title: "登录 EQUAI",
    description: "开始浏览器授权登录，返回授权链接和授权码。把链接给用户，请用户在 equai.vip 登录（或注册）后点「授权」，然后调用 equai_login_check。",
    inputSchema: { force: z.boolean().optional().describe("已登录时也重新登录（换账号）") },
  }, ({ force }) => run(() => {
    setAgent(agentName() || "mcp");
    return loginStart(agentName(), force);
  }));

  server.registerTool("equai_login_check", {
    title: "检查登录授权",
    description: "检查用户是否已在网页上授权；可以等待一段时间。授权成功后会保存登录状态。",
    inputSchema: { wait_seconds: waitSeconds },
  }, ({ wait_seconds }) => run(() => loginCheck(wait_seconds ?? MAX_WAIT)));

  server.registerTool("equai_logout", {
    title: "退出登录",
    description: "在本机退出 EQUAI 登录（删除本机保存的 Key）。",
    annotations: { destructiveHint: true },
  }, () => run(async () => logout()));

  server.registerTool("equai_recharge_link", {
    title: "充值链接",
    description: "获取 EQUAI 网站的充值页面链接，交给用户在网页上扫码充值（1 元 = 1 积分）。",
    inputSchema: { points: z.number().int().min(1).max(50000).optional().describe("建议充值的积分（会预填在网页上）") },
    annotations: { readOnlyHint: true },
  }, ({ points }) => run(() => recharge(points)));

  server.registerTool("equai_about", {
    title: "EQUAI 功能和价格",
    description: "EQUAI 的愿景、所有功能介绍和最新价格。用户问「能做什么」「多少钱」时调用。",
    annotations: { readOnlyHint: true },
  }, () => run(async () => {
    const value = await intro();
    return { ok: true, welcome: value.welcome, vision: value.vision, tagline: value.tagline, features: value.features, pricing: value.pricing, notes: value.notes, examples: value.examples, site: value.links?.site };
  }));

  server.registerTool("equai_video_create", {
    title: "生成视频",
    description: "用 EQUAI 生成视频：只有文字是文生视频；给 image 是首帧图生视频（可加 last_frame 尾帧）；给 references 是多参考生成（图片/视频/音频）。"
      + `价格见 equai_about（按清晰度计费，与时长无关）。超过 ${confirmAbove()} 积分会返回 CONFIRM_REQUIRED，需用户同意后带 confirm=true。完成后自动下载到本地。`,
    inputSchema: {
      prompt: z.string().max(4000).describe("用户对画面的描述，原样传入，EQUAI 会自动优化"),
      quality: z.enum(["720p", "1080p", "2k"]).optional().describe("清晰度，默认 720p"),
      duration: z.number().int().min(5).max(15).optional().describe("时长（秒），5–15，默认 5"),
      ratio: z.enum(["16:9", "9:16"]).optional().describe("画面比例：16:9 横屏（默认），9:16 竖屏"),
      image: z.string().optional().describe("首帧图片的本地路径（图生视频）"),
      last_frame: z.string().optional().describe("尾帧图片的本地路径（需同时给 image）"),
      references: z.array(z.string()).max(12).optional().describe("参考素材的本地路径：图片 ≤ 9、视频 ≤ 3、音频 ≤ 3"),
      confirm: z.boolean().optional().describe(`用户已同意这次花费（超过 ${confirmAbove()} 积分时必须）`),
      output_dir: z.string().optional().describe("作品保存目录，默认 ./equai-output"),
      wait_seconds: waitSeconds,
    },
  }, (input) => run(() => {
    setAgent(agentName() || "mcp");
    return createVideo({
      prompt: input.prompt, quality: input.quality, duration: input.duration, ratio: input.ratio, image: input.image,
      lastFrame: input.last_frame, references: input.references, confirm: input.confirm, outDir: input.output_dir,
      waitSeconds: input.wait_seconds ?? MAX_WAIT,
    });
  }));

  const paid = {
    confirm: z.boolean().optional().describe(`用户已同意这次花费（超过 ${confirmAbove()} 积分时必须）`),
    output_dir: z.string().optional().describe("作品保存目录，默认 ./equai-output"),
    wait_seconds: waitSeconds,
  };
  const waitFor = (input: { output_dir?: string; wait_seconds?: number; confirm?: boolean }) => ({
    confirm: input.confirm, outDir: input.output_dir, waitSeconds: input.wait_seconds ?? MAX_WAIT,
  });

  server.registerTool("equai_long_video_create", {
    title: "生成长视频",
    description: "按分镜生成 16–60 秒的连续长视频：每段约 15 秒，segments 的段数 = 时长 ÷ 15 向上取整（16–30 秒 2 段、31–45 秒 3 段、46–60 秒 4 段）。720P 最长 60 秒，1080P 最长 30 秒，按段计费。",
    inputSchema: {
      segments: z.array(z.string().max(4000)).min(2).max(4).describe("按时间顺序的每段画面描述（用户原话）"),
      duration: z.number().int().min(16).max(60).optional().describe("总时长（秒），默认 段数 × 15"),
      quality: z.enum(["720p", "1080p"]).optional().describe("清晰度，默认 720p"),
      ratio: z.enum(["16:9", "9:16"]).optional(),
      ...paid,
    },
  }, (input) => run(() => {
    setAgent(agentName() || "mcp");
    return createLongVideo({ segments: input.segments, duration: input.duration, quality: input.quality, ratio: input.ratio, ...waitFor(input) });
  }));

  server.registerTool("equai_commerce_remix", {
    title: "电商复刻",
    description: "参考一条 5–15 秒的原视频，保留镜头、动作和节奏，把里面的商品、人物或场景换成用户的图片。成片与原视频同时长、同画幅。",
    inputSchema: {
      video: z.string().describe("原视频的本地路径（5–15 秒）"),
      replacements: z.array(z.object({
        image: z.string().describe("替换图的本地路径"),
        role: z.enum(["product", "person", "scene"]).describe("替换原视频里的：product 商品 / person 人物 / scene 场景"),
      })).min(1).max(6),
      prompt: z.string().max(2000).optional().describe("补充要求（用户原话），如包装上的文字、「我们的商品没有拉链」"),
      quality: z.enum(["720p", "1080p"]).optional().describe("清晰度，默认 720p"),
      ...paid,
    },
  }, (input) => run(() => {
    setAgent(agentName() || "mcp");
    return createCommerceRemix({ video: input.video, replacements: input.replacements, prompt: input.prompt, quality: input.quality, ...waitFor(input) });
  }));

  server.registerTool("equai_digital_human", {
    title: "数字人口播",
    description: "人物照片 + 音频生成口播视频。只给 audio：按音频说话（目前最长 60 秒）；再给 script：按文案朗读（目前最多 280 字、标点不计，成片约 60 秒以内），audio 作为音色参考。超出限制时服务端会说明原因。",
    inputSchema: {
      image: z.string().describe("清晰正面人物照片的本地路径"),
      audio: z.string().describe("音频的本地路径（MP3 / WAV / M4A / FLAC / AAC / OGG）"),
      script: z.string().max(1000).optional().describe("要朗读的文案（用户原话）"),
      ratio: z.enum(["16:9", "9:16"]).optional(),
      prompt: z.string().max(2000).optional().describe("动作、表情要求，如「自然微笑，偶尔点头」"),
      ...paid,
    },
  }, (input) => run(() => {
    setAgent(agentName() || "mcp");
    return createDigitalHuman({ image: input.image, audio: input.audio, script: input.script, ratio: input.ratio, prompt: input.prompt, ...waitFor(input) });
  }));

  server.registerTool("equai_digital_human_estimate", {
    title: "数字人文案估价",
    description: "估算一段文案做成数字人的时长和价格，不扣积分。",
    inputSchema: { script: z.string().min(1).max(1000) },
    annotations: { readOnlyHint: true },
  }, ({ script }) => run(() => estimateScript(script)));

  server.registerTool("equai_image_edit", {
    title: "图片编辑 / 生成",
    description: "按描述修改图片（给 images 参考图，最多 10 张），或不给图直接按描述生成。按张计费。",
    inputSchema: {
      prompt: z.string().max(20000).describe("要怎么改，或要生成什么（用户原话）"),
      images: z.array(z.string()).max(10).optional().describe("参考图的本地路径"),
      quality: z.enum(["standard", "2k", "4k"]).optional().describe("清晰度，默认 standard"),
      aspect_ratio: z.enum(ASPECT_RATIOS).optional().describe("图片比例，默认 auto"),
      count: z.number().int().min(1).max(20).optional().describe("生成几张，默认 1"),
      ...paid,
    },
  }, (input) => run(() => {
    setAgent(agentName() || "mcp");
    return createImageEdit({ prompt: input.prompt, images: input.images, quality: input.quality, aspectRatio: input.aspect_ratio, count: input.count, ...waitFor(input) });
  }));

  server.registerTool("equai_music_create", {
    title: "音乐：翻唱 / 原创",
    description: "给 source（原曲）就是翻唱：按新风格、人声重新编曲，歌词留空会自动识别原曲歌词。不给 source 就是原创：需要 lyrics（可先用 equai_music_lyrics 写），或选择无人声 / 纯器乐。输出 MP3。",
    inputSchema: {
      source: z.string().optional().describe("原曲的本地路径（MP3 / WAV / M4A / FLAC / MP4）"),
      style: z.string().max(100).optional().describe("风格，如 流行、民谣、摇滚、纯器乐，默认 流行"),
      voice: z.enum(VOICES).optional().describe("人声，默认 不指定"),
      lyrics: z.string().max(20000).optional().describe("歌词"),
      prompt: z.string().max(2000).optional().describe("编曲要求（用户原话）"),
      title: z.string().max(100).optional(),
      ...paid,
    },
  }, (input) => run(() => {
    setAgent(agentName() || "mcp");
    return createMusic({ source: input.source, style: input.style, voice: input.voice, lyrics: input.lyrics, prompt: input.prompt, title: input.title, ...waitFor(input) });
  }));

  server.registerTool("equai_music_lyrics", {
    title: "AI 写歌词",
    description: "按主题免费写一版歌词草稿，不扣积分。给用户看过、按需修改后，再用 equai_music_create 生成。",
    inputSchema: {
      theme: z.string().min(1).max(500).describe("歌曲主题（用户原话）"),
      style: z.string().max(100).optional(),
      voice: z.enum(VOICES).optional(),
    },
    annotations: { readOnlyHint: true },
  }, ({ theme, style, voice }) => run(() => draftLyrics(theme, style, voice)));

  server.registerTool("equai_video_enhance", {
    title: "视频高清 / 补帧 / 去字幕",
    description: "处理一段已有视频（最长 60 秒）：enhance 放大到 4K 并补到 60 帧（可选 preset 画面风格、detail 细节增强，细节增强需要 4–15 秒）；interpolate 只补到 60 帧；desub 擦除硬字幕（没检测到字幕不扣费）。",
    inputSchema: {
      video: z.string().describe("视频的本地路径"),
      mode: z.enum(["enhance", "interpolate", "desub"]).optional().describe("处理方式，默认 enhance"),
      preset: z.enum(["default", "natural", "cinema"]).optional().describe("画面风格（仅 enhance）：默认 / 自然 / 电影"),
      detail: z.enum(["1080p", "2k"]).optional().describe("细节增强档位（仅 enhance）"),
      ...paid,
    },
  }, (input) => run(() => {
    setAgent(agentName() || "mcp");
    return createEnhance({ video: input.video, mode: input.mode, preset: input.preset, detail: input.detail, ...waitFor(input) });
  }));

  server.registerTool("equai_task_wait", {
    title: "等待任务完成",
    description: "等待生成任务完成并自动下载作品到本地。还没完成时返回当前进度，可以再次调用。",
    inputSchema: {
      task_id: z.string().describe("任务 ID（vid_ 开头）"),
      output_dir: z.string().optional().describe("作品保存目录，默认 ./equai-output"),
      wait_seconds: waitSeconds,
    },
  }, ({ task_id, output_dir, wait_seconds }) => run(() => waitTask(task_id, { waitSeconds: wait_seconds ?? MAX_WAIT, outDir: output_dir })));

  server.registerTool("equai_task_get", {
    title: "查看任务",
    description: "查看一个任务的状态、进度、花费和优化后的提示词（不下载）。",
    inputSchema: { task_id: z.string() },
    annotations: { readOnlyHint: true },
  }, ({ task_id }) => run(async () => summarize(await getTask(task_id))));

  server.registerTool("equai_task_list", {
    title: "最近的任务",
    description: "列出最近的生成任务。",
    inputSchema: {
      status: z.enum(["queued", "running", "completed", "failed", "cancelled"]).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    },
    annotations: { readOnlyHint: true },
  }, ({ status: state, limit }) => run(() => listTasks(state, limit ?? 20)));

  server.registerTool("equai_task_cancel", {
    title: "取消任务",
    description: "取消还在排队或运行中的任务。注意：任务已经开始运行后再取消，仍会扣费，取消前请先告诉用户。",
    inputSchema: { task_id: z.string() },
    annotations: { destructiveHint: true },
  }, ({ task_id }) => run(() => cancelTask(task_id)));

  await server.connect(new StdioServerTransport());
}
