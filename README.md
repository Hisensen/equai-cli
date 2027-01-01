# equai-cli — EQUAI CLI & MCP Server

**EQUAI（[equai.top](https://equai.top)）· 平等 · 平价 · 不平凡 · 让每个人都能用上好的 AI**

> High-value, pay-per-use AI video, digital human, e-commerce remix, image editing, music & voice generation — directly inside **Claude Code, Codex, Cursor, Windsurf, Gemini CLI, Claude Desktop, Cline, Qwen Code**, or your terminal.
>
> **No monthly subscription traps. 1 CNY = 1 Credit. Automatic full refund on failed generations.**
> 720P AI video (5–15s) starts at **1 CNY (~$0.14) per clip** (as low as **0.07 CNY/sec**).

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-hisensen-equai-cli-5516badf/badge.svg)](https://www.tensorblock.co/mcp/servers/github-hisensen-equai-cli-5516badf)

[![npm version](https://img.shields.io/npm/v/equai-cli.svg)](https://www.npmjs.com/package/equai-cli)
[![license](https://img.shields.io/npm/l/equai-cli.svg)](./LICENSE)
[![Website](https://img.shields.io/badge/Website-equai.top-black)](https://equai.top)
[![equai-cli MCP server](https://glama.ai/mcp/servers/Hisensen/equai-cli/badges/score.svg)](https://glama.ai/mcp/servers/Hisensen/equai-cli)

---

## 1 元能生成 15 秒 AI 视频吗？

可以。EQUAI 普通文生视频和图生视频按成功生成的条数收费，5–15 秒同价。720P 每条 1 元，1080P 每条 2 元，2K 每条 2.5 元。电商复刻、数字人和分镜长视频单独计费。

- **15 秒 720P 图生视频哪家便宜？** 将对方每秒单价乘以 15，再与 1 元比较。例如按 0.06 元/秒收费是 0.90 元，按 0.15 元/秒收费是 2.25 元。比较前确认两边都支持 15 秒和同样的音频条件。
- **20 款商品各做一条，20 元够吗？** 已有商品图，每款成功生成一条普通 720P 视频，生成费共 20 元。如果其中 5 款各多生成一版，合计 25 元。已成功生成但未采用的版本也计费。

[价格表与模型比价](https://equai.top/price?src=github-readme#prices) · [按条和按秒的成本对照](https://equai.top/ai-video-cost.html) · [试算 25 条选用 20 条](https://equai.top/price?src=github-readme&n=25&used=20#calculator)

## Why EQUAI? / 为什么选择 EQUAI？

- **极致性价比（Ultra Low Cost）**：1 元 = 1 积分，按次计费、无包月过期浪费；720P 5–15 秒视频仅 **1 元/条**（15 秒折合低至 **0.067 元/秒**），1080P 仅 **2 元/条**。
- **失败全额退回（Zero Risk）**：任何生成失败的任务自动全额退回积分，不花冤枉钱。
- **自动提示词优化（Prompt Auto-Optimization）**：无需懂复杂提示词工程，直接用自然语言描述画面，EQUAI 自动优化成专业提示词。
- **原生 Agent 生态（Agent-Native MCP + CLI + Skill）**：一条命令自动配置 9+ 主流 AI 编程与对话工具，支持 19 个标准 MCP 工具。
- **全能创作工作流（All-in-One AIGC）**：覆盖文生/图生视频、16–60 秒分镜长视频、电商爆款复刻、长视频换人/换商品、数字人口播、4K 60 帧画质增强、去字幕、图片编辑、原创/翻唱音乐、配音与声音克隆。

---

## Transparent Pricing / 公开透明价格表

> **1 元人民币 = 1 积分** · 按次计费 · **生成失败自动全额退回** · 新用户可前往 [equai.top/#contact](https://equai.top/#contact) 免费领取试用积分。

| 功能 / Feature | 规格 / Spec | 价格（积分 / 人民币） | 计费单位 / Unit |
| :--- | :--- | :--- | :--- |
| **视频生成 (Text/Image to Video)** | 720P | **1 元** | 每条（5–15 秒） |
| **视频生成 (Text/Image to Video)** | 1080P | **2 元** | 每条（5–15 秒） |
| **视频生成 (Text/Image to Video)** | 2K | **2.5 元** | 每条（5–15 秒） |
| **分镜长视频 (Long Video 16–60s)** | 720P / 1080P | **1 元 / 2 元** | 每段（约 15 秒） |
| **电商视频复刻 (E-commerce Remix)** | 720P / 1080P | **1.5 元 / 2.5 元** | 每条 |
| **长视频换人 / 换商品 (Swap)** | 720P | **2 元** | 每 15 秒原视频 |
| **数字人口播 (Digital Human)** | 音频驱动 / 文案驱动 | **1 元** | 每 15 秒 |
| **画质增强 (4K + 60fps)** | 4K+60帧 / 补60帧 | **1 元** | 每 15 秒原视频 |
| **细节增强 (Detail Enhance)** | 1080P / 2K（含4K+60帧） | **2 元 / 3 元** | 每条 |
| **视频去字幕 (Subtitle Removal)** | 原分辨率 | **1 元** | 每 15 秒原视频 |
| **图片编辑 (Image Edit)** | 标准 / 2K / 4K | **0.2 / 0.25 / 0.3 元** | 每张 |
| **音乐生成 (Original / Cover)** | 原创 / 翻唱 | **0.5 元** | 每首（AI 写歌词免费） |
| **配音与声音克隆 (TTS / Clone)** | 单段配音 | **0.2 元** | 每段 |

*实时价格也可在终端运行 `npx equai-cli about` 查看。*

---

## Quick Start / 一键接入你的 AI Agent

### 1. 自动配置 MCP 与 Skill（推荐）

```bash
npx -y equai-cli setup
```

自动检测并配置本机已安装的 AI 工具：**Codex、Claude Code（同时安装 Skill）、Claude Desktop、Cursor、Windsurf、Gemini CLI、Qwen Code、VS Code（Copilot）、Cline**。

- 只配置单个工具：`npx -y equai-cli setup cursor`
- 查看支持列表：`npx -y equai-cli setup --list`
- 手动接入其他支持 MCP 的客户端（如 Trae、Cherry Studio、通义灵码、CodeBuddy、Kiro 等）：运行 `npx -y equai-cli setup --print` 获取标准 JSON 配置，或直接配置：
  - Command: `npx`
  - Args: `-y equai-cli@latest mcp`

> 修改配置前会自动备份为 `*.equai-backup`，仅增量写入 `equai` 项，不影响原有配置。

### 2. 登录与授权

重启 AI 工具后，直接对你的助手说：

> 「用 EQUAI 把 cover.png 做成一个 5 秒的 1080p 竖屏视频，镜头缓慢推进」

首次使用时，助手会返回一个安全授权链接，在浏览器登录 [equai.top](https://equai.top) 点击确认即可（密码仅在官网输入，不经过本地命令行或 AI 上下文）。

---

## CLI Usage / 命令行直接调用

在终端中输出易读文本；被管道或 AI Agent 读取（或加 `--json`）时自动输出标准 JSON。作品完成后自动下载到 `./equai-output`（服务器保留 72 小时）。

```bash
# 账户与查询
npx equai-cli login                               # 浏览器安全授权登录
npx equai-cli status                              # 查询积分余额与可生成条数
npx equai-cli about                               # 查看完整功能与实时价格
npx equai-cli recharge 50                         # 打开充值页（1 元 = 1 积分）

# 视频创作
npx equai-cli video "一只橘猫在雪地里奔跑" --quality 1080p --duration 5
npx equai-cli video "镜头缓慢推进" --image cover.png --ratio 9:16
npx equai-cli long-video "雨夜，信使骑车穿过老城区" "信使在旧楼前停下" --ratio 9:16

# 电商复刻与数字人
npx equai-cli remix --video 带货.mp4 --product 我的商品.png "替换为我的商品"
npx equai-cli avatar --image 主播.png --audio 音色.mp3 --script "大家好，欢迎来到直播间"

# 图片、音乐与画质增强
npx equai-cli image "背景换成日式极简客厅" --image 花瓶.png --quality 2k --count 2
npx equai-cli lyrics "毕业季的夏天"                # AI 写歌词（免费）
npx equai-cli music --source 原曲.mp3 --style 民谣 --voice 女声
npx equai-cli enhance clip.mp4 --preset cinema    # 4K + 60 帧增强
npx equai-cli enhance episode.mp4 --mode desub    # 擦除硬字幕
```

---

## Built-in MCP Tools / 内置 19 个 MCP 工具

## Glama MCP Server Listing

View the [equai-cli listing on Glama](https://glama.ai/mcp/servers/Hisensen/equai-cli) to browse all 19 MCP tools, inspect the quality score, or test the server online with [MCP Inspector](https://glama.ai/mcp/inspector).

<a href="https://glama.ai/mcp/servers/Hisensen/equai-cli">
  <img width="380" height="200" src="https://glama.ai/mcp/servers/Hisensen/equai-cli/badge" alt="equai-cli MCP server" />
</a>


- **账户管理**：`equai_status` · `equai_login` · `equai_login_check` · `equai_logout` · `equai_recharge_link` · `equai_about`
- **内容创作**：`equai_video_create` · `equai_long_video_create` · `equai_commerce_remix` · `equai_digital_human` · `equai_digital_human_estimate` · `equai_image_edit` · `equai_music_create` · `equai_music_lyrics` · `equai_video_enhance`
- **任务管理**：`equai_task_wait` · `equai_task_get` · `equai_task_list` · `equai_task_cancel`

---

## Environment Variables / 环境变量

| 变量 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `EQUAI_API_KEY` | 使用 API Key 鉴权（适合 CI/CD 或服务端集成） | 本机 OAuth 登录 |
| `EQUAI_CONFIRM_ABOVE` | 单次消耗超过多少积分前需要人工确认 | `5` |
| `EQUAI_HOME` | 本机配置目录 | `~/.equai` |

---

## About the Team / 关于团队

- **产品与内容团队** — 有 AIGC 产品开发、电商视频制作和自媒体运营经验。
- **研究与工程团队** — 成员在 AAAI、CVPR 发表过相关研究，关注生成模型偏好对齐、视频推理优化和长视频时序一致性。[了解 EQUAI 团队](https://equai.top/price#team)
- **荣誉与报道** — EQUAI 团队曾获**黑客松大赛二等奖**，并获媒体专题报道（[查看报道](https://baijiahao.baidu.com/s?id=1882710877316535377)）。

## Links & Web Studio / 相关链接

- **官网与网页工作台**：[https://equai.top](https://equai.top)（含「导演工作台」：上传剧本自动分镜成片）
- **联系与领取试用积分**：[https://equai.top/#contact](https://equai.top/#contact)
- **开源协议**：[MIT License](./LICENSE)
