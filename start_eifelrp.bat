@echo off
setlocal
title EifelRP — Smartphone Overlay ^& Companion Server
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
    echo.
    echo Download Python from https://www.python.org/downloads/
    echo Be sure to check "Add python.exe to PATH" during installation.
    echo.
    pause
    exit /b 1
)

%PY_CMD% -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>&1
if not %errorlevel%==0 (
    echo [ERROR] EifelRP requires Python 3.10 or newer.
    %PY_CMD% --version
    echo.
    pause
    exit /b 1
)

%PY_CMD% -c "import webview" >nul 2>&1
if not %errorlevel%==0 (
    echo First-time setup: installing pywebview for the Smartphone Overlay...
    echo.
    %PY_CMD% -m pip install -r requirements.txt
    if not %errorlevel%==0 (
        echo.
        echo [ERROR] Could not install pywebview.
        echo You can still run the zero-dependency browser dashboard via start_browser_only.bat.
        echo.
        pause
        exit /b 1
    )
    echo.
)

echo Starting EifelRP (Smartphone Overlay + Companion Server)...
echo.
echo   [F9]  Show / Hide Smartphone Overlay (in Eifel Free Roam — customizable in Settings)
echo   [F10] Toggle Mouse Click Mode vs Driving Mode (when phone is open)
echo   Full Map Dashboard: http://127.0.0.1:8765/
echo.
%PY_CMD% backend\overlay.py %*
pause
