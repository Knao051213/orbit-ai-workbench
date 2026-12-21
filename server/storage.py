import json
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit

import pywintypes
import win32crypt
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, SecretStr

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.getenv("ORBIT_DATA", ROOT / ".local")).resolve()
PRESETS = {
    "DeepSeek": ("https://api.deepseek.com", "deepseek-flash"),
    "通义千问": ("https://dashscope.aliyuncs.com/compatible-mode/v1", "qwen-plus"),
    "OpenAI": ("https://api.openai.com/v1", "gpt-5-mini"),
    "Ollama": ("http://127.0.0.1:11434/v1", "qwen3:4b"),
    "自定义": ("", ""),
}
DEFAULTS = [
    (
        "scout",
        "情报研究员",
        "从材料中提取事实，核实来源",
        "拆解问题，梳理证据与出处，指出需要核实的部分。",
        0,
    ),
    (
        "analyst",
        "数据分析师",
        "分析表格，解读业务趋势",
        "核算数据、注明统计口径，提炼有证据支持的结论，合适时使用表格。",
        1,
    ),
    (
        "writer",
        "内容策划师",
        "撰写文案，整理专业报告",
        "结合目标读者写出简洁、有结构、可以直接交付的中文内容。",
        2,
    ),
    (
        "engineer",
        "研发工程师",
        "解读代码，设计开发方案",
        "依据已有技术资料分析架构、接口和测试，从可实施的最小改动入手。",
        3,
    ),
    (
        "editor",
        "质量审核员",
        "核查细节，完善最终交付",
        "检查证据和逻辑，修正错误，补齐遗漏，交付修订后的完整成果。",
        4,
    ),
]


class AgentSpec(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=20)
    bio: str = Field(min_length=1, max_length=60)
    prompt: str = Field(min_length=1, max_length=4000)
    face: int = Field(ge=0, le=7)


class Settings(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    provider: str = "DeepSeek"
    url: str = PRESETS["DeepSeek"][0]
    model: str = Field(default="deepseek-flash", min_length=1, max_length=160)
    key: SecretStr = SecretStr("")

    def public(self):
        return self.model_dump(exclude={"key"})


@contextmanager
def db():
    DATA.mkdir(exist_ok=True, parents=True)
    connection = sqlite3.connect(DATA / "orbit.db")
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def initialize():
    with db() as con:
        con.executescript("""
            CREATE TABLE IF NOT EXISTS agents(id TEXT PRIMARY KEY, spec TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, payload TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS secrets(url TEXT PRIMARY KEY, cipher BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS prefs(id INTEGER PRIMARY KEY, config TEXT NOT NULL);
        """)
        if not con.execute("SELECT 1 FROM prefs").fetchone():
            con.execute("INSERT INTO prefs VALUES(1,?)", (json.dumps(Settings().public()),))
            for ident, name, bio, prompt, face in DEFAULTS:
                spec = AgentSpec(name=name, bio=bio, prompt=prompt, face=face)
                con.execute("INSERT INTO agents VALUES(?,?)", (ident, spec.model_dump_json()))
        for ident, payload in con.execute("SELECT id,payload FROM tasks").fetchall():
            task = json.loads(payload)
            if task["status"] in ("running", "queued"):
                task.update(status="failed", error="服务重启中断了任务，可以重新执行。")
                con.execute("UPDATE tasks SET payload=? WHERE id=?", (json.dumps(task), ident))


def agents():
    with db() as con:
        return [
            {"id": i, **json.loads(data)}
            for i, data in con.execute("SELECT * FROM agents ORDER BY rowid")
        ]


def settings():
    with db() as con:
        return Settings.model_validate_json(
            con.execute("SELECT config FROM prefs WHERE id=1").fetchone()[0]
        )


def options():
    with db() as con:
        endpoints = [r[0] for r in con.execute("SELECT url FROM secrets")]
    return {**settings().public(), "presets": PRESETS, "saved": endpoints}


def credential(config: Settings):
    config.url = config.url.rstrip("/")
    try:
        url = urlsplit(config.url)
        local = url.hostname in {"localhost", "127.0.0.1", "::1"}
        valid = url.scheme == "https" or (local and url.scheme == "http")
        if (
            not valid
            or not url.hostname
            or url.username
            or url.password
            or url.query
            or url.fragment
            or config.provider not in PRESETS
            or len(config.url) > 500
        ):
            raise ValueError()
    except ValueError:
        raise HTTPException(400, "请填写有效的 HTTPS 接口地址或本地模型地址。")
    key = config.key.get_secret_value().strip()
    if key:
        if len(key) > 2048 or not key.isascii() or not key.isprintable():
            raise HTTPException(400, "密钥格式有误，请检查后重试。")
        return key
    with db() as con:
        row = con.execute("SELECT cipher FROM secrets WHERE url=?", (config.url,)).fetchone()
    if row:
        try:
            return win32crypt.CryptUnprotectData(row[0], None, None, None, 1)[1].decode()
        except (pywintypes.error, UnicodeDecodeError):
            raise HTTPException(400, "当前 Windows 账户无法解密，请重新输入密钥。")
    if local:
        return "local"
    raise HTTPException(400, "请先在模型设置中为当前接口配置 API Key。")


def configure(config: Settings):
    key = credential(config)
    with db() as con:
        if config.key.get_secret_value().strip():
            cipher = win32crypt.CryptProtectData(key.encode(), "Orbit", None, None, None, 1)
            con.execute("INSERT OR REPLACE INTO secrets VALUES(?,?)", (config.url, cipher))
        con.execute("UPDATE prefs SET config=? WHERE id=1", (json.dumps(config.public()),))


def save(task):
    with db() as con:
        con.execute(
            """INSERT INTO tasks VALUES(?,?) ON CONFLICT(id)
                       DO UPDATE SET payload=excluded.payload""",
            (task["id"], json.dumps(task, ensure_ascii=False)),
        )


def fetch(ident):
    with db() as con:
        row = con.execute("SELECT payload FROM tasks WHERE id=?", (ident,)).fetchone()
    if not row:
        raise HTTPException(404, "找不到该任务。")
    return json.loads(row[0])
