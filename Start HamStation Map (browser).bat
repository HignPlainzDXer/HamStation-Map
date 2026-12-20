@echo off
title HamStation Map
cd /d "%~dp0"
set "PY=python"
if exist "..\ham-station\.venv\Scripts\python.exe" set "PY=..\ham-station\.venv\Scripts\python.exe"
"%PY%" app.py --browser
pause
