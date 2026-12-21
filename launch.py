"""Double-click launcher for the local Windows build."""

import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = 18645
URL = f"http://127.0.0.1:{PORT}"
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def running():
    try:
        with OPENER.open(URL + "/api/health", timeout=1) as response:
            return json.load(response).get("app") == "orbit-workbench"
    except (OSError, ValueError):
        return False


def environment():
    work = ROOT.parent.parent / "work"
    if ROOT.parent.name == "outputs" and (work / "orbit-data" / "orbit.db").exists():
        return work / "venv", work / "orbit-data"
    return ROOT / ".venv", ROOT / ".local"


def dependencies(venv):
    python = venv / "Scripts" / "python.exe"
    requirements = ROOT / "requirements.txt"
    marker = venv / ".orbit-installed"
    if python.exists() and marker.exists() and marker.read_bytes() == requirements.read_bytes():
        return python
    uv = shutil.which("uv")
    print("正在准备 Orbit 运行环境…")
    if not python.exists():
        command = [uv, "venv", "--python", sys.executable] if uv else [sys.executable, "-m", "venv"]
        subprocess.run([*command, str(venv)], check=True)
    command = (
        [uv, "pip", "install", "--python", str(python)] if uv else [str(python), "-m", "pip", "install"]
    )
    subprocess.run([*command, "-r", str(requirements)], check=True)
    marker.write_bytes(requirements.read_bytes())
    return python


def main():
    if not running():
        venv, data = environment()
        python = dependencies(venv)
        data.mkdir(parents=True, exist_ok=True)
        env = dict(os.environ, ORBIT_DATA=str(data), PYTHONUTF8="1")
        with (data / "service.log").open("ab") as log:
            process = subprocess.Popen(
                [
                    str(python),
                    "-B",
                    "-m",
                    "uvicorn",
                    "server.app:app",
                    "--host",
                    "127.0.0.1",
                    "--port",
                    str(PORT),
                    "--no-access-log",
                ],
                cwd=ROOT,
                env=env,
                creationflags=subprocess.CREATE_NO_WINDOW,
                stdout=log,
                stderr=log,
                stdin=subprocess.DEVNULL,
            )
        print("正在启动 Orbit…")
        for _ in range(90):
            if running():
                break
            if process.poll() is not None:
                break
            time.sleep(1)
        if not running():
            print("启动失败，请检查端口或查看日志", data / "service.log")
            return 1
    print(URL)
    if "--no-browser" not in sys.argv:
        webbrowser.open(URL)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
