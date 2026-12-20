@echo off
rem HamStation Map in its own window. Uses HamStation's Python environment if there is one.
cd /d "%~dp0"
set "PY=pythonw"
if exist "..\ham-station\.venv\Scripts\pythonw.exe" set "PY=..\ham-station\.venv\Scripts\pythonw.exe"
start "" "%PY%" app.py
