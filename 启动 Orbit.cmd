@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set PYTHONUTF8=1
set PYTHONDONTWRITEBYTECODE=1
where py.exe >nul 2>&1
if errorlevel 1 (
  python launch.py %*
) else (
  py -3.12 launch.py %*
)
if errorlevel 1 pause
