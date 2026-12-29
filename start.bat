@echo off
setlocal
cd /d "%~dp0"

if not exist "backend\venv\Scripts\python.exe" (
    echo [ERROR] backend\venv not found. Please run setup.bat first.
    pause
    exit /b 1
)

if not exist "frontend\node_modules" (
    echo [ERROR] frontend\node_modules not found. Please run setup.bat first.
    pause
    exit /b 1
)

echo Starting ClipForge Backend (port 8000) and Frontend (port 5173)...

pushd "%~dp0backend"
start "ClipForge - Backend" cmd /k "venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload"
popd

pushd "%~dp0frontend"
start "ClipForge - Frontend" cmd /k "call npm run dev -- --host"
popd

timeout /t 5 /nobreak >nul
start "" "http://localhost:5173"
