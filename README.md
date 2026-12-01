# equai-cli

**EQUAI 命令行与 MCP 工具：让每个人都能用上好的 AI。**

在 Codex、Claude Code 等 AI 助手里，直接说「用 EQUAI 把 cover.png 做成一个 5 秒的视频」就能创作：视频生成、长视频、电商复刻、数字人、图片编辑、音乐、视频高清 / 去字幕。登录、充值和积分明细都在 [equai.top](https://equai.top) 上完成。

## 一键安装

```bash
npx -y equai-cli setup
```

自动找到电脑上装的 AI 工具，一次全部配好：Codex、Claude Code（同时安装 skill）、Claude 桌面版、Cursor、Windsurf、Gemini CLI、Qwen Code、VS Code（Copilot）、Cline。

- 只装一个：`npx -y equai-cli setup cursor`
- 看支持哪些：`npx -y equai-cli setup --list`
- Trae、通义灵码、CodeBuddy、Kiro 等其他支持 MCP 的工具：运行 `npx -y equai-cli setup --print`，把打印出的配置粘贴到它的 MCP 设置里

修改配置文件前会先备份成 `*.equai-backup`，只加入 `equai` 这一项，不动原有的其他配置。

重启 AI 工具后就可以用了。第一次使用时，助手会给你一个链接，在浏览器里登录 EQUAI 并点「授权」即可，密码只在网站上输入。

## 命令行

```bash
npx equai-cli login                               # 浏览器授权登录
npx equai-cli status                              # 积分余额、还能做几条视频
npx equai-cli about                               # 功能和价格
npx equai-cli video "一只橘猫在雪地里奔跑" --quality 1080p --duration 5
npx equai-cli video "镜头缓慢推进" --image cover.png --ratio 9:16
npx equai-cli long-video "雨夜，信使骑车穿过老城区" "信使在旧楼前停下" --ratio 9:16
npx equai-cli remix --video 带货.mp4 --product 我的商品.png "我们的商品没有拉链"
npx equai-cli avatar --image 主播.png --audio 音色.mp3 --script "大家好，欢迎来到直播间"
npx equai-cli image "背景换成日式客厅" --image 花瓶.png --quality 2k --count 2
npx equai-cli music --source 原曲.mp3 --style 民谣 --voice 女声       # 翻唱
npx equai-cli lyrics "毕业季的夏天"                                  # AI 写歌词（免费）
npx equai-cli music --lyrics-file 歌词.txt --style 流行               # 原创
npx equai-cli enhance clip.mp4 --preset cinema                     # 4K + 60 帧
npx equai-cli enhance episode.mp4 --mode desub                     # 去字幕
npx equai-cli recharge 50                         # 打开充值页
npx equai-cli task list
```

作品完成后会自动下载到 `./equai-output`。服务器只保留 48–72 小时。

在终端里输出给人看的文字；被其他程序或 AI 助手读取时（或加 `--json`），输出 JSON。

## 计费

- 新用户想先免费试用：打开 [equai.top/#contact](https://equai.top/#contact) 联系负责人，免费领取试用积分
- 1 元 = 1 积分，按次计费，生成失败自动全额退回
- 单次超过 5 积分时，助手会先征得你的同意（`EQUAI_CONFIRM_ABOVE` 可以调整）
- 最新价格：`npx equai-cli about`

## 线路

有两条 API 线路（国内 api.a805k6.cn、备用 equai.top，都直连广州），第一次使用时自动测速选择，连不上会自动切换。也可以手动指定：`EQUAI_REGION=cn` 或 `EQUAI_REGION=global`。

## 环境变量

| 变量 | 作用 |
|---|---|
| `EQUAI_API_KEY` | 直接使用某个 API Key（不使用本机登录） |
| `EQUAI_REGION` | `cn` / `global`，固定线路 |
| `EQUAI_CONFIRM_ABOVE` | 超过多少积分需要确认，默认 5 |
| `EQUAI_HOME` | 本机配置目录，默认 `~/.equai` |

## MCP 工具

- 账户：`equai_status` · `equai_login` · `equai_login_check` · `equai_logout` · `equai_recharge_link` · `equai_about`
- 创作：`equai_video_create` · `equai_long_video_create` · `equai_commerce_remix` · `equai_digital_human` · `equai_digital_human_estimate` · `equai_image_edit` · `equai_music_create` · `equai_music_lyrics` · `equai_video_enhance`
- 任务：`equai_task_wait` · `equai_task_get` · `equai_task_list` · `equai_task_cancel`

手动配置：命令 `npx`，参数 `-y equai-cli@latest mcp`。
