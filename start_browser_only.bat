@echo off
setlocal
title EifelRP — Companion Server (Browser Only)
cd /d "%~dp0"

set "PY_CMD="
where python >nul 2>&1
if %errorlevel%==0 (
    set "PY_CMD=python"
) else (
    where py >nul 2>&1
    if %errorlevel%==0 (
        set "PY_CMD=py -3"
    )
)

if "%PY_CMD%"=="" (
    echo [ERROR] Python 3.10+ was not found on your PATH.
    echo Download Python from https://www.python.org/downloads/
    echo.
    pause
    exit /b 1
)

echo Starting EifelRP Companion Server (zero-dependency browser mode)...
echo.
echo   Full Map Dashboard: http://127.0.0.1:8765/
echo   Phone Web View    : http://127.0.0.1:8765/phone.html
echo.
%PY_CMD% backend\server.py %*
pause
