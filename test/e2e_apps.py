"""End-to-end for the second batch (long video, commerce remix, digital human, image edit, music, video enhance)
against a local equai-api, with a logged-in active account. Nothing leaves this machine.

    python test/e2e_apps.py /path/to/equai-api /path/to/fixtures

fixtures: clip8.mp4 (8 s), long20.mp4 (20 s), voice.wav (6 s), voice40.wav (40 s), face.png, song.mp3, and bin/
holding ffmpeg + ffprobe for the server.
"""
from __future__ import annotations

import json
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx

API = Path(sys.argv[1]).resolve()
FIX = Path(sys.argv[2]).resolve()
CLI = Path(__file__).resolve().parent.parent / "dist" / "cli.js"
NODE = os.environ.get("NODE", "node")
ROOT = Path(tempfile.mkdtemp(prefix="equai-e2e-apps-"))
sock = socket.socket()
sock.bind(("127.0.0.1", 0))
PORT = sock.getsockname()[1]
sock.close()
BASE = f"http://127.0.0.1:{PORT}"
sys.stdout.reconfigure(line_buffering=True)

server_env = {
    **os.environ,
    "PATH": f"{FIX / 'bin'}:{os.environ['PATH']}",
    "PYTHONPATH": str(API),
    "H3_DATA_DIR": str(ROOT / "data"),
    "H3_LOCAL_INPUT_DIR": str(ROOT / "inputs"),
    "H3_LOCAL_OUTPUT_DIR": str(ROOT / "videos"),
    "H3_LOCAL_RESULT_DIR": str(ROOT / "results"),
    "H3_LOCAL_OUTPUTS": "1",
    "H3_WORKER_TRANSFER_BACKEND": "local",
    "H3_PUBLIC_BASE_URL": BASE,
    "H3_TRANSFER_BASE_URL": BASE,
    "H3_SITE_BASE_URL": BASE,
    "H3_DOWNLOAD_SECRET": "download-secret-for-tests-0123456789abcdef",
    "H3_TRANSFER_SECRET": "transfer-secret-for-tests-0123456789abcdef",
    "H3_ADMIN_PASSWORD": "admin-password-for-tests-0123456789",
    "H3_COOKIE_SECURE": "0",
    "H3_DISPATCH_INTERVAL": "3600",
    "H3_POLL_INTERVAL": "3600",
    "H3_PORTAL_DIR": str(API / "portal"),
    **json.loads(os.environ.get("E2E_SERVER_ENV", "{}")),
}
cli_env = {**os.environ, "EQUAI_HOME": str(ROOT / "home"), "EQUAI_BASE_URL": BASE, "EQUAI_SITE_URL": BASE}
passed = 0
results: list[tuple[str, str]] = []


def check(label: str, condition: bool, detail: object = "") -> None:
    global passed
    if not condition:
        print(f"FAIL  {label}\n      {json.dumps(detail, ensure_ascii=False)[:1500]}")
        raise SystemExit(1)
    passed += 1
    print(f"ok    {label}")


def cli(*args: str, env: dict | None = None) -> dict:
    done = subprocess.run([NODE, str(CLI), *args, "--json", "--no-wait"], cwd=ROOT, env={**cli_env, **(env or {})},
                          capture_output=True, text=True, timeout=180)
    try:
        return json.loads(done.stdout)
    except json.JSONDecodeError:
        raise SystemExit(f"not JSON from `equai {' '.join(args)}`:\n{done.stdout}\n{done.stderr}")


def db():
    conn = sqlite3.connect(next((ROOT / "data").glob("*.sqlite3")))
    conn.row_factory = sqlite3.Row
    return conn


def outcome(label: str, value: dict, created_prefix: str = "vid_") -> dict:
    """A feature either creates a task, or the local server says the service is off; a wrong field is a failure."""
    if value.get("ok") and str(value.get("id", "")).startswith(created_prefix):
        results.append((label, f"已创建任务 {value['id']}（{value.get('status')}，预计 {value.get('estimate')} 积分）"))
        return value
    error = value.get("error", {})
    check(f"{label}：服务端接受了请求格式", error.get("code") in {"SERVICE_UNAVAILABLE"} and error.get("status") == 503, value)
    results.append((label, f"本地服务未开启（{error.get('message')}）"))
    return value


server = subprocess.Popen([sys.executable, "-m", "uvicorn", "main:app", "--port", str(PORT), "--log-level", "warning"],
                          cwd=API, env=server_env)
try:
    for _ in range(100):
        try:
            if httpx.get(f"{BASE}/health", timeout=1).status_code == 200:
                break
        except httpx.HTTPError:
            time.sleep(0.2)

    # a logged-in, recharged account
    started = cli("login", "--no-browser")
    site = httpx.Client(base_url=BASE)
    site.post("/api/account/register", json={"username": "apps_user", "password": "apps-password-123"})
    site.post(f"/api/account/cli-auth/{started['user_code']}/approve", headers={"Origin": BASE})
    mcp_login = subprocess.run([NODE, "--input-type=module", "-e", f"""
import {{ loginCheck }} from {json.dumps(str(CLI.parent / 'account.js'))};
console.log(JSON.stringify(await loginCheck(5)));"""], env=cli_env, capture_output=True, text=True, timeout=60)
    logged = json.loads(mcp_login.stdout)
    check("登录", logged["logged_in"] is True, mcp_login.stdout + mcp_login.stderr)
    # the person in charge gives trial points (admin top-up), then the account recharges: simulated here
    with db() as conn:
        conn.execute("UPDATE merchants SET status='active',balance_milli=100000,activated_at=? WHERE username='apps_user'", (time.time(),))
        conn.execute("UPDATE api_keys SET status='active'")

    about = cli("about")
    features = {row["feature"] for row in about["pricing"]}
    check("价格表覆盖第二批全部功能", {"长视频", "电商复刻", "数字人", "图片编辑", "音乐", "画质增强", "去字幕"} <= features, sorted(features))
    check("功能介绍里有长视频和视频高清", {"long-video", "video-enhance"} <= {f["id"] for f in about["features"]}, about["features"])

    # ---- 长视频
    bad = cli("long-video", "只有一段")
    check("长视频：段数不够先在本地拦下", bad["error"]["code"] == "INVALID_INPUT", bad)
    mismatch = cli("long-video", "一", "二", "三", "--duration", "20")
    check("长视频：段数和时长对不上时说明需要几段", "需要 2 段" in mismatch["error"]["message"], mismatch)
    hd = cli("long-video", "一", "二", "三", "--quality", "1080p")
    check("长视频：1080P 最长 30 秒", "30" in hd["error"]["message"], hd)
    made = outcome("长视频", cli("long-video", "雨夜，红色雨衣的信使骑车穿过老城区", "信使在旧楼前停下，抬头看向亮灯的窗户", "--ratio", "9:16"))
    if made.get("ok"):
        check("长视频：按 2 段估价 2 积分", made["estimate"] == 2, made)
        task = cli("task", "get", made["id"])
        check("长视频：任务可以查询", task["status"] in {"queued", "dispatching"}, task)

    # ---- 电商复刻
    no_role = cli("remix", "--video", str(FIX / "clip8.mp4"))
    check("电商复刻：没有替换图时说明要什么", no_role["error"]["code"] == "INVALID_INPUT" and "product" in no_role["error"]["message"], no_role)
    too_long = cli("remix", "--video", str(FIX / "long20.mp4"), "--product", str(FIX / "face.png"))
    check("电商复刻：原视频超过 15 秒在本地拦下", "5–15 秒" in too_long["error"]["message"], too_long)
    outcome("电商复刻", cli("remix", "--video", str(FIX / "clip8.mp4"), "--product", str(FIX / "face.png"), "我们的商品没有拉链"))

    # ---- 数字人
    outcome("数字人（音频驱动）", cli("avatar", "--image", str(FIX / "face.png"), "--audio", str(FIX / "voice.wav"), "自然微笑"))
    text = cli("avatar", "--image", str(FIX / "face.png"), "--audio", str(FIX / "voice.wav"), "--script", "大家好，欢迎来到直播间，今天给大家介绍一款新品。")
    if text.get("ok") is False and text["error"]["code"] != "SERVICE_UNAVAILABLE":
        check("数字人（文案驱动）：先估价", False, text)
    outcome("数字人（文案驱动）", text)

    # ---- 图片编辑
    many = cli("image", "保留花瓶，背景换成日式客厅", "--image", str(FIX / "face.png"), "--quality", "4k", "--count", "20")
    if many.get("ok") is False and many["error"]["code"] == "CONFIRM_REQUIRED":
        check("图片编辑：20 张 4K = 6 积分，超过 5 积分先问", many["error"]["estimate"] == 6, many)
    else:
        outcome("图片编辑（20 张）", many, "img_")
    outcome("图片编辑", cli("image", "保留花瓶，背景换成日式客厅", "--image", str(FIX / "face.png"), "--aspect", "4:3"), "img_")
    bad_aspect = cli("image", "x", "--aspect", "7:3")
    check("图片编辑：比例不对在本地拦下", bad_aspect["error"]["code"] == "INVALID_INPUT", bad_aspect)

    # ---- 音乐
    no_lyrics = cli("music", "--style", "民谣", "--voice", "女声")
    check("音乐原创：没歌词时提示先写歌词或选无人声", "equai_music_lyrics" in no_lyrics["error"]["message"], no_lyrics)
    cover = outcome("音乐翻唱", cli("music", "--source", str(FIX / "song.mp3"), "--style", "流行", "--voice", "女声"), "mus_")
    if cover.get("ok"):
        # the worker finishes (simulated): the MP3 comes from /v1/music/tasks/{id}/download, which needs the key
        (ROOT / "videos" / "music").mkdir(parents=True, exist_ok=True)
        (ROOT / "videos" / "music" / "song.mp3").write_bytes(b"ID3" + b"0" * 64)
        with db() as conn:
            conn.execute(
                """UPDATE merchant_tasks SET status='completed',progress=100,finished_at=?,output_expires_at=?,
                billing_status='captured',artifacts=? WHERE id=?""",
                (time.time(), time.time() + 3600,
                 json.dumps([{"name": "song.mp3", "media": "audio", "storage": "local", "path": "music/song.mp3", "size_bytes": 67}]),
                 cover["id"]))
        done = subprocess.run([NODE, str(CLI), "task", "wait", cover["id"], "--json", "--out", str(ROOT / "downloads")],
                              cwd=ROOT, env=cli_env, capture_output=True, text=True, timeout=120)
        song = json.loads(done.stdout)
        check("音乐：完成后带 Key 下载 MP3", song["status"] == "completed" and Path(song["files"][0]).read_bytes()[:3] == b"ID3", song)
        check("音乐：完成后建议下一步", bool(song.get("next_steps")), song)
    outcome("音乐原创（纯器乐）", cli("music", "--style", "纯器乐", "--voice", "无人声", "温暖明亮"), "mus_")

    # ---- 视频高清 / 去字幕
    outcome("视频高清 4K + 60 帧", cli("enhance", str(FIX / "clip8.mp4"), "--preset", "cinema"))
    outcome("只补到 60 帧", cli("enhance", str(FIX / "clip8.mp4"), "--mode", "interpolate"))
    outcome("去字幕", cli("enhance", str(FIX / "clip8.mp4"), "--mode", "desub"))
    detail_long = cli("enhance", str(FIX / "long20.mp4"), "--detail", "1080p")
    check("细节增强：超过 15 秒在本地拦下", "4–15 秒" in detail_long["error"]["message"], detail_long)

    # ---- MCP: every tool is listed with its schema
    listed = subprocess.run([NODE, "--input-type=module", "-e", f"""
import {{ Client }} from "@modelcontextprotocol/sdk/client/index.js";
import {{ StdioClientTransport }} from "@modelcontextprotocol/sdk/client/stdio.js";
const client = new Client({{ name: "Codex", version: "1.0" }});
await client.connect(new StdioClientTransport({{ command: process.execPath, args: [{json.dumps(str(CLI))}, "mcp"], env: {{ ...process.env }} }}));
const tools = (await client.listTools()).tools.map((t) => t.name);
const bad = await client.callTool({{ name: "equai_long_video_create", arguments: {{ segments: ["一", "二", "三"], duration: 20 }} }});
console.log(JSON.stringify({{ tools, bad: JSON.parse(bad.content[0].text), isError: bad.isError }}));
await client.close();"""], cwd=CLI.parent.parent, env=cli_env, capture_output=True, text=True, timeout=60)
    mcp = json.loads(listed.stdout or "{}")
    wanted = {"equai_long_video_create", "equai_commerce_remix", "equai_digital_human", "equai_digital_human_estimate",
              "equai_image_edit", "equai_music_create", "equai_music_lyrics", "equai_video_enhance"}
    check("MCP 列出第二批全部工具", wanted <= set(mcp.get("tools", [])), listed.stderr or mcp)
    check("MCP 工具出错时返回 isError 和易懂的原因", mcp["isError"] is True and "需要 2 段" in mcp["bad"]["error"]["message"], mcp)

    print(f"\n全部通过：{passed} 项\n")
    for label, text in results:
        print(f"  {label}：{text}")
finally:
    server.terminate()
    server.wait(timeout=10)
