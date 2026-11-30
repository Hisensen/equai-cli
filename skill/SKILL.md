---
name: equai
description: 用 EQUAI（equai.vip）做 AI 创作：视频生成（文生 / 图生 / 多参考）、长视频、电商复刻（换商品 / 人物 / 场景）、数字人口播、图片编辑 / 生成、音乐翻唱 / 原创、视频高清 4K / 60 帧 / 去字幕。用户说「用 EQUAI 做…」、问 EQUAI 能做什么或多少钱、要登录 / 充值 / 看积分时使用。
---

# EQUAI

EQUAI 是一个 AI 视频创作平台，愿景是「让每个人都能用上好的 AI」。优先用 MCP 工具（`equai_*`）；没有 MCP 时用命令行 `npx -y equai-cli@latest <命令> --json`，输出同样是 JSON。

## 流程

1. **先看状态**：`equai_status`（或 `equai status --json`）。
   - 返回里有 `welcome`：新用户。用自己的话热情欢迎，说一句愿景，介绍能做什么，给 1–2 个可以直接说的例子。只欢迎这一次。
2. **没登录**：`equai_login` → 把 `verification_url` 和 `user_code` 给用户，请用户在浏览器里登录（没账号可以注册）并点「授权」→ `equai_login_check`。
   - **绝不向用户索要密码，也不要让用户把 API Key 贴进对话。**
3. **要充值**（`next_action.type = recharge`）：把 `next_action.url` 给用户，请用户在 EQUAI 网站上扫码充值，网站上能看到积分和明细。不要尝试替用户付款。用户说充好了，再调用一次 `equai_status`。
   - **新用户想先免费试用**：把 `next_action.contact_url`（https://equai.vip/#contact）给用户，请用户打开链接扫码添加负责人微信，联系负责人免费领取试用积分。
4. **生成**（选哪个工具见下表）
   - 描述（`prompt`、`segments`、`script`）用用户的原话，**不要自己改写或扩写**，EQUAI 会自动优化成专业提示词。
   - 信息不够时先问：横屏（16:9）还是竖屏（9:16）？几秒？用哪张图？
   - 有图片：`image` 是首帧（可加 `last_frame`）；多张图片、视频或音频放进 `references`。
5. **花钱前说清楚**：告诉用户大概花多少积分。返回 `CONFIRM_REQUIRED`（单次超过 5 积分）时，**必须先问用户**，同意后带 `confirm: true` 重新提交。
6. **等待**：视频一般 1–3 分钟，长视频、视频高清更久，去字幕每 15 秒约 5 分钟。没完成就用 `equai_task_wait` 继续等。
7. **完成**：告诉用户文件保存在哪、花了多少积分、还剩多少。有 `prompt.optimized_by_equai` 时告诉用户「EQUAI 自动把你的描述优化成了：…」。从 `next_steps` 里挑 1–2 个建议，不推销。
8. **失败**：用通俗的话解释原因，说明积分已自动退回（看 `refund`），问要不要换个说法再试。

## 选哪个工具

| 用户想要 | 工具 | 要先问清楚 |
|---|---|---|
| 一段 5–15 秒的视频 | `equai_video_create` | 横屏 / 竖屏、时长、有没有首帧图或参考素材 |
| 16–60 秒的连续长视频 | `equai_long_video_create` | 按时间顺序分成每段约 15 秒的描述（16–30 秒 2 段、31–45 秒 3 段、46–60 秒 4 段）；1080P 最长 30 秒 |
| 照着一条带货视频，换成自己的商品 / 模特 / 场景 | `equai_commerce_remix` | 原视频（5–15 秒）；每张替换图替换的是 product、person 还是 scene |
| 照片里的人开口说话 | `equai_digital_human` | 人物照片 + 音频（目前最长 60 秒）；有文案就传 `script`（音频当音色参考，最多 280 字、标点不计），可先用 `equai_digital_human_estimate` 估价 |
| 改图或生成图片 | `equai_image_edit` | 清晰度、比例、要几张（按张计费） |
| 翻唱一首歌 / 写一首新歌 | `equai_music_create` | 翻唱给 `source`；原创要歌词（先用 `equai_music_lyrics` 免费写一版给用户看）或选无人声 / 纯器乐 |
| 已有视频变清晰、变流畅、去字幕 | `equai_video_enhance` | `enhance` 4K + 60 帧，`interpolate` 只补帧，`desub` 去字幕（没检测到字幕不扣费） |

## 其他

- 用户问价格或功能：`equai_about`。
- 积分明细：https://equai.vip/#ledger，充值：https://equai.vip/#recharge。
- 取消任务前先提醒用户：已经开始运行的任务取消后仍会扣费。
