"""End-to-end: the equai CLI against a local equai-api (temporary data dir; nothing leaves this machine).

    python test/e2e_local.py /path/to/equai-api

Walks a brand-new user through: welcome -> browser login (register + approve on the "site") -> pending account
-> recharge (simulated) -> cost confirmation -> submit with an image -> wait -> download, then the MCP server.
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
CLI = Path(__file__).resolve().parent.parent / "dist" / "cli.js"
NODE = os.environ.get("NODE", "node")
ROOT = Path(tempfile.mkdtemp(prefix="equai-e2e-"))
port = socket.socket()
port.bind(("127.0.0.1", 0))
PORT = port.getsockname()[1]
port.close()
BASE = f"http://127.0.0.1:{PORT}"

server_env = {
    **os.environ,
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
DB = ROOT / "data" / "h3.sqlite3"

passed = 0
sys.stdout.reconfigure(line_buffering=True)


def check(label: str, condition: bool, detail: object = "") -> None:
    global passed
    if not condition:
        print(f"FAIL  {label}\n      {detail}")
        raise SystemExit(1)
    passed += 1
    print(f"ok    {label}")


def cli(*args: str, env: dict | None = None) -> dict:
    done = subprocess.run([NODE, str(CLI), *args, "--json"], cwd=ROOT, env={**cli_env, **(env or {})},
                          capture_output=True, text=True, timeout=120)
    try:
        return json.loads(done.stdout)
    except json.JSONDecodeError:
        raise SystemExit(f"not JSON from `equai {' '.join(args)}`:\n{done.stdout}\n{done.stderr}")


def db():
    found = next((ROOT / "data").glob("*.sqlite3"), None) or next((ROOT / "data").glob("*.db"))
    conn = sqlite3.connect(found)
    conn.row_factory = sqlite3.Row
    return conn


server = subprocess.Popen([sys.executable, "-m", "uvicorn", "main:app", "--port", str(PORT), "--log-level", "warning"],
                          cwd=API, env=server_env)
try:
    for _ in range(100):
        try:
            if httpx.get(f"{BASE}/health", timeout=1).status_code == 200:
                break
        except httpx.HTTPError:
            time.sleep(0.2)
    else:
        raise SystemExit("server did not start")

    # 1. a new user: welcome, not logged in
    first = cli("status")
    check("新用户第一次看到欢迎语", first.get("welcome", {}).get("vision") == "让每个人都能用上好的 AI。", first)
    check("没登录时下一步是登录", first["logged_in"] is False and first["next_action"]["tool"] == "equai_login", first)
    check("欢迎语只出现一次", "welcome" not in cli("status"))
    about = cli("about")
    check("介绍里有价格", any(row["feature"] == "视频生成" for row in about["pricing"]), about)

    # 2. login: the CLI gets a link; the person registers and approves on the site
    started = cli("login", "--no-browser")
    check("登录返回网站授权链接", started["verification_url"].startswith(f"{BASE}/#cli-auth?code="), started)
    site = httpx.Client(base_url=BASE)
    made = site.post("/api/account/register", json={"username": "e2e_user", "password": "e2e-password-123"})
    check("在网站上注册", made.status_code == 201, made.text)
    shown = site.get(f"/api/account/cli-auth/{started['user_code']}")
    check("网站能看到授权请求", shown.status_code == 200 and "EQUAI CLI" in shown.json()["client_name"], shown.text)
    approved = site.post(f"/api/account/cli-auth/{started['user_code']}/approve", headers={"Origin": BASE})
    check("在网站上点授权", approved.status_code == 200, approved.text)
    # `equai login` in JSON mode returns the link at once; finish with the MCP-style check through status
    home_config = json.loads((ROOT / "home" / "config.json").read_text())
    check("本机记着待完成的登录", "pendingLogin" in home_config, home_config)

    # 3. MCP server: list tools, finish the login, read status
    mcp_script = f"""
import {{ Client }} from "@modelcontextprotocol/sdk/client/index.js";
import {{ StdioClientTransport }} from "@modelcontextprotocol/sdk/client/stdio.js";
const client = new Client({{ name: "Codex", version: "1.0" }});
await client.connect(new StdioClientTransport({{ command: process.execPath, args: [{json.dumps(str(CLI))}, "mcp"], env: {{ ...process.env }} }}));
const tools = (await client.listTools()).tools.map((t) => t.name);
const check = await client.callTool({{ name: "equai_login_check", arguments: {{ wait_seconds: 5 }} }});
const status = await client.callTool({{ name: "equai_status", arguments: {{}} }});
console.log(JSON.stringify({{ tools, instructions: client.getInstructions(), check: JSON.parse(check.content[0].text), status: JSON.parse(status.content[0].text) }}));
await client.close();
"""
    ran = subprocess.run([NODE, "--input-type=module", "-e", mcp_script], cwd=CLI.parent.parent, env=cli_env,
                         capture_output=True, text=True, timeout=60)
    mcp = json.loads(ran.stdout or "{}") if ran.returncode == 0 else {}
    check("MCP 服务列出全部工具", {"equai_status", "equai_login", "equai_video_create", "equai_task_wait"} <= set(mcp.get("tools", [])), ran.stderr or mcp)
    check("MCP 带使用说明（不索要密码、超过 5 积分先问）", "不要向用户索要密码" in mcp["instructions"] and "5 积分" in mcp["instructions"])
    check("MCP 完成登录", mcp["check"]["logged_in"] is True and mcp["check"]["username"] == "e2e_user", mcp["check"])
    check("未开通账户：下一步是去网站充值", mcp["status"]["account_status"] == "pending" and mcp["status"]["next_action"]["type"] == "recharge", mcp["status"])
    check("未开通账户：同时告诉用户可以联系负责人免费领取试用", "联系负责人免费领取试用积分" in mcp["status"]["next_action"]["message"]
          and mcp["status"]["next_action"]["contact_url"].endswith("/#contact"), mcp["status"])
    check("欢迎语里写了怎么免费领取试用", any("/#contact" in note for note in first["welcome"]["notes"]), first["welcome"])
    with db() as conn:
        key_name = conn.execute("SELECT name FROM api_keys").fetchone()["name"]
    check("Key 名称标明来自命令行", key_name.startswith("EQUAI CLI · "), key_name)

    # 4. generating before recharge is refused with the recharge link
    refused = cli("video", "一只橘猫在雪地里奔跑")
    check("未开通时生成：提示领取试用或充值开通", refused["error"]["code"] == "ACCOUNT_PENDING" and "#recharge" in refused["error"]["next_action"]["url"]
          and refused["error"]["next_action"]["contact_url"].endswith("/#contact"), refused)

    # 5. "recharge" 3 points (simulated payment): account opens, keys turn on
    with db() as conn:
        conn.execute("UPDATE merchants SET status='active',balance_milli=3000,activated_at=? WHERE username='e2e_user'", (time.time(),))
        conn.execute("UPDATE api_keys SET status='active'")
    after = cli("status")
    check("充值后可以生成，并显示还能做几条", after["can_generate"] is True and after["can_make"]["1080P 视频"] == 1, after)

    # 6. cost rules: not enough balance -> recharge link; above the line -> confirmation
    with db() as conn:
        conn.execute("UPDATE merchants SET balance_milli=1000 WHERE username='e2e_user'")
    short = cli("video", "海边日落", "--quality", "1080p")
    check("余额不够：不上传、不提交，直接给充值链接", short["error"]["code"] == "INSUFFICIENT_BALANCE"
          and short["error"]["next_action"]["url"].endswith("/#recharge?points=10"), short)
    with db() as conn:
        conn.execute("UPDATE merchants SET balance_milli=3000 WHERE username='e2e_user'")
    asked = cli("video", "海边日落", "--quality", "1080p", env={"EQUAI_CONFIRM_ABOVE": "1"})
    check("超过确认线：先问用户", asked["error"]["code"] == "CONFIRM_REQUIRED" and asked["error"]["estimate"] == 2, asked)

    # 7. confirmed submit with a first-frame image, without waiting
    image = ROOT / "cover.png"
    image.write_bytes(bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000"
                                    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"))
    submitted = cli("video", "镜头缓慢推进", "--image", str(image), "--quality", "1080p", "--ratio", "9:16",
                    "--yes", "--no-wait", env={"EQUAI_CONFIRM_ABOVE": "1"})
    check("确认后提交成功（图生视频）", submitted.get("ok") is True and submitted["id"].startswith("vid_"), submitted)
    task_id = submitted["id"]
    listed = cli("task", "list")
    check("任务列表里能看到", any(t["id"] == task_id for t in listed["tasks"]), listed)

    # 8. the GPU finishes (simulated): wait downloads the video and shows EQUAI's optimized prompt
    out = ROOT / "videos" / "e2e"
    out.mkdir(parents=True, exist_ok=True)
    (out / "result.mp4").write_bytes(b"\x00\x00\x00\x18ftypmp42" + b"0" * 64)
    payload_update = {"_original_prompt": "镜头缓慢推进", "prompt": "低角度缓慢推镜，主体居中，柔和侧光", "_prompt_compiled": True}
    with db() as conn:
        payload = json.loads(conn.execute("SELECT payload FROM merchant_tasks WHERE id=?", (task_id,)).fetchone()["payload"])
        payload.update(payload_update)
        conn.execute(
            """UPDATE merchant_tasks SET status='completed',progress=100,payload=?,artifacts=?,finished_at=?,
            output_expires_at=?,billing_status='captured' WHERE id=?""",
            (json.dumps(payload, ensure_ascii=False),
             json.dumps([{"name": "result.mp4", "media": "video", "storage": "local", "path": "e2e/result.mp4", "size_bytes": 80}]),
             time.time(), time.time() + 3600, task_id),
        )
    waited = cli("task", "wait", task_id, "--out", str(ROOT / "downloads"))
    check("等待完成并自动下载", waited["status"] == "completed" and Path(waited["files"][0]).read_bytes()[4:8] == b"ftyp", waited)
    check("展示 EQUAI 自动优化后的提示词", waited["prompt"]["optimized_by_equai"] == payload_update["prompt"], waited)
    check("完成后给积分明细链接和下一步建议", waited["ledger"].endswith("/#ledger") and waited["next_steps"], waited)

    # 9. logout
    cli("logout")
    check("退出后回到未登录", cli("status")["logged_in"] is False)
    print(f"\n全部通过：{passed} 项")
finally:
    server.terminate()
    server.wait(timeout=10)
