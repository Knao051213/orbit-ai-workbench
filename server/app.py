import asyncio
import json
import logging
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated
from urllib.parse import quote

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import documents, engine, storage

live = {}
jobs = {}
capacity = asyncio.Semaphore(3)
log = logging.getLogger("orbit")


@asynccontextmanager
async def lifespan(_):
    storage.initialize()
    yield
    active = list(jobs.values())
    for job in active:
        job.cancel()
    await asyncio.gather(*active, return_exceptions=True)


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])


@app.middleware("http")
async def local_only(request: Request, call_next):
    if request.method not in ("GET", "HEAD"):
        origin = request.headers.get("origin")
        if request.headers.get("x-orbit") != "1" or (
            origin and origin != str(request.base_url).rstrip("/")
        ):
            return JSONResponse({"detail": "请从本机工作台发起请求。"}, status_code=403)
        if int(request.headers.get("content-length", "0")) > 6 * 1024 * 1024:
            return JSONResponse({"detail": "上传文件不能超过 5 MB。"}, status_code=413)
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'"
    )
    return response


@app.exception_handler(RequestValidationError)
async def invalid_input(_, __):
    return JSONResponse({"detail": "输入有误，请检查必填项和字段长度。"}, status_code=422)


@app.get("/api/health")
async def health():
    return {"app": "orbit-workbench"}


@app.get("/api/state")
async def state():
    with storage.db() as con:
        rows = con.execute("""
            SELECT json_extract(payload,'$.id'),json_extract(payload,'$.title'),
              json_extract(payload,'$.status'),json_extract(payload,'$.created'),
              json_extract(payload,'$.tokens'),json_extract(payload,'$.phase'),
              json_extract(payload,'$.model'),json_extract(payload,'$.steps'),
              json_extract(payload,'$.auto'),json_extract(payload,'$.attachment')
            FROM tasks ORDER BY rowid DESC
        """).fetchall()
    summaries = []
    for ident, title, status, created, tokens, phase, model, steps, auto, attachment in rows:
        current = live.get(ident, {})
        workers = current.get("steps", json.loads(steps))
        summaries.append(
            {
                "id": ident,
                "title": title,
                "created": created,
                "status": current.get("status", status),
                "model": model,
                "tokens": current.get("tokens", tokens),
                "phase": current.get("phase", phase),
                "members": [s["face"] for s in workers],
                "auto": bool(auto),
                "attachment": attachment,
            }
        )
    return {"agents": storage.agents(), "tasks": summaries, "settings": storage.options()}


@app.post("/api/settings/{action}")
async def setup(action: str, data: storage.Settings):
    if action == "clear":
        with storage.db() as con:
            con.execute("DELETE FROM secrets WHERE url=?", (data.url,))
    elif action == "test":
        key = storage.credential(data)
        try:
            await engine.ask(data, key, "测试助手", "只回复 OK。", "请回复 OK", 100)
        except engine.TaskError as exc:
            raise HTTPException(400, str(exc))
        except Exception:  # noqa: BLE001 - never send provider response bodies to the browser
            raise HTTPException(400, "连接失败，请检查接口和模型名称。")
    elif action == "save":
        storage.configure(data)
    else:
        raise HTTPException(404)
    return storage.options()


@app.post("/api/agents")
@app.put("/api/agents/{ident}")
async def save_agent(data: storage.AgentSpec, ident: str | None = None):
    people = storage.agents()
    if any(a["name"] == data.name and a["id"] != ident for a in people):
        raise HTTPException(400, "已有同名智能体，请换一个名字。")
    if not ident and len(people) >= 32:
        raise HTTPException(400, "当前最多保存 32 个智能体。")
    if ident and not any(a["id"] == ident for a in people):
        raise HTTPException(404, "找不到智能体。")
    ident = ident or uuid.uuid4().hex
    with storage.db() as con:
        con.execute(
            """INSERT INTO agents VALUES (?,?) ON CONFLICT(id)
                       DO UPDATE SET spec=excluded.spec""",
            (ident, data.model_dump_json()),
        )
    return {"id": ident}


@app.delete("/api/agents/{ident}")
async def delete_agent(ident: str):
    if len(storage.agents()) < 2:
        raise HTTPException(400, "请至少保留一个智能体。")
    with storage.db() as con:
        con.execute("DELETE FROM agents WHERE id=?", (ident,))
    return {"ok": True}


def details(task):
    return {k: v for k, v in task.items() if k not in ("context", "people", "url")}


def current_task(ident):
    return live.get(ident) or storage.fetch(ident)


def run(task):
    ident = task["id"]
    config = storage.Settings(provider=task["provider"], url=task["url"], model=task["model"])
    key = storage.credential(config)
    task.update(status="queued", phase="等待执行", error="")
    storage.save(task)
    live[ident] = task

    async def worker():
        try:
            async with capacity:
                await engine.execute(task, config, key)
        except asyncio.CancelledError:
            task.update(status="cancelled", phase="已停止")
        except engine.TaskError as exc:
            task.update(status="failed", phase="任务失败", error=str(exc))
        except Exception as exc:  # noqa: BLE001 - persist a terminal state for unexpected worker failures
            log.error("Task %s failed with %s", ident, type(exc).__name__)
            task.update(
                status="failed", phase="任务失败", error="执行异常，请检查模型服务和输入材料后重试。"
            )
        finally:
            for step in task["steps"]:
                if step["status"] == "running":
                    step["status"] = task["status"]
            task["updated"] = time.time()
            storage.save(task)
            live.pop(ident, None)
            jobs.pop(ident, None)

    jobs[ident] = asyncio.create_task(worker())


@app.post("/api/tasks")
async def new_task(
    prompt: str = Form(...),
    members: str = Form(""),
    review: bool = Form(False),
    attachment: Annotated[UploadFile | None, File()] = None,
    parent: str = Form(""),
):
    prompt = prompt.strip()
    if not 1 <= len(prompt) <= 6000:
        raise HTTPException(400, "请填写 1 至 6000 个字符的任务要求。")
    if len(jobs) >= 12:
        raise HTTPException(429, "队列已满，请等其他任务完成。")
    people = storage.agents()
    if members:
        ids = list(dict.fromkeys(members.split(",")))
        catalog = {a["id"]: a for a in people}
        if len(ids) > 5 or not all(i in catalog for i in ids):
            raise HTTPException(400, "请重新选择 1 至 5 个智能体。")
        people = [catalog[i] for i in ids]
    context, original, notes = "", "", []
    if parent:
        previous = storage.fetch(parent)
        if previous["status"] != "done":
            raise HTTPException(400, "原任务尚未完成。")
        context = (
            "原任务要求\n"
            + previous["prompt"]
            + "\n已有成果\n"
            + previous["steps"][-1]["output"][:18000]
        )
        notes.append("已引用成果 · " + previous["title"])
    if attachment:
        original = Path(attachment.filename or "文档").name[:140]
        raw = await attachment.read(5 * 1024 * 1024 + 1)
        body = await asyncio.to_thread(documents.extract, original, raw)
        context += f"\n附件 {original}\n{body}"
        notes.append(f"已解析 {original} · {len(body)} 字符")
    config = storage.settings()
    item = dict(
        id=uuid.uuid4().hex,
        title=prompt.splitlines()[0][:35],
        prompt=prompt,
        attachment=original,
        context=context,
        people=people,
        auto=not members,
        notes=notes,
        review=review,
        created=time.time(),
        tokens=0,
        steps=[],
        source=parent,
        **config.public(),
    )
    run(item)
    return details(item)


@app.get("/api/tasks/{ident}")
async def get_task(ident: str):
    return details(current_task(ident))


@app.get("/api/tasks/{ident}/stream")
async def watch(ident: str, request: Request):
    current_task(ident)

    async def changes():
        previous = ""
        while not await request.is_disconnected():
            task = current_task(ident)
            snapshot = json.dumps(details(task), ensure_ascii=False)
            if snapshot != previous:
                yield f"data: {snapshot}\n\n"
                previous = snapshot
            if ident not in live:
                break
            await asyncio.sleep(0.3)

    return StreamingResponse(changes(), media_type="text/event-stream")


@app.post("/api/tasks/{ident}/{action}")
async def control(ident: str, action: str):
    task = current_task(ident)
    if action == "approve" and task["status"] == "review":
        task["approved"] = True
        run(task)
    elif action == "stop" and ident in jobs:
        jobs[ident].cancel()
        await asyncio.gather(jobs[ident], return_exceptions=True)
    elif action == "stop" and task["status"] == "review":
        task.update(status="cancelled", phase="已停止")
        storage.save(task)
    elif action == "retry" and task["status"] in ("failed", "cancelled"):
        task.update(id=uuid.uuid4().hex, created=time.time(), tokens=0, **storage.settings().public())
        task.pop("updated", None)
        task.pop("approved", None)
        for step in task["steps"]:
            step.update(status="pending", tools=[], output="")
        run(task)
    else:
        raise HTTPException(409, "任务状态已改变，请刷新后重试。")
    return details(task)


@app.delete("/api/tasks/{ident}")
async def remove(ident: str):
    if ident in live:
        raise HTTPException(409, "请先停止任务。")
    with storage.db() as con:
        con.execute("DELETE FROM tasks WHERE id=?", (ident,))
    return {"ok": True}


@app.get("/api/files/{ident}/{fmt}")
async def download(ident: str, fmt: str):
    task = storage.fetch(ident)
    if task["status"] != "done" or fmt not in ("md", "xlsx", "docx"):
        raise HTTPException(404)
    data, mime = await asyncio.to_thread(documents.export, task, fmt)
    filename = quote(task["title"], safe="") + "." + fmt
    return Response(
        data,
        media_type=mime,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}"},
    )


app.mount("/", StaticFiles(directory=storage.ROOT / "web" / "dist", html=True, check_dir=False))
