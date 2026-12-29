@echo off
setlocal
cd /d "%~dp0"

echo ============================================
echo   ClipForge - Windows Setup
echo ============================================
echo.

echo [1/5] Checking Python, Node.js, and FFmpeg...
set "PY_CMD=python"
py -3.12 --version >nul 2>&1
if %errorlevel%==0 (
    set "PY_CMD=py -3.12"
) else (
    python --version >nul 2>&1
    if %errorlevel% neq 0 (
        echo [ERROR] Python is not installed. Run install_tools_windows.bat first.
        pause
        exit /b 1
    )
)
%PY_CMD% --version

node -v >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed. Run install_tools_windows.bat first.
    pause
    exit /b 1
)
node -v

ffmpeg -version >nul 2>&1
if %errorlevel% neq 0 (
    echo [WARN] FFmpeg not found on PATH. Ensure Gyan.FFmpeg is installed and reopen terminal.
) else (
    echo FFmpeg detected.
)

echo.
echo [2/5] Creating Python virtual environment (backend\venv)...
if not exist "backend\venv\Scripts\python.exe" (
    %PY_CMD% -m venv backend\venv
    if %errorlevel% neq 0 (
        echo [ERROR] Failed to create backend\venv.
        pause
        exit /b 1
    )
)

echo.
echo [3/5] Installing Python backend dependencies...
backend\venv\Scripts\python.exe -m pip install --upgrade pip
backend\venv\Scripts\python.exe -m pip install -r backend\requirements.txt
if %errorlevel% neq 0 (
    echo [ERROR] Failed to install backend Python dependencies.
    pause
    exit /b 1
)

echo.
echo [4/5] Installing frontend Node dependencies...
pushd frontend
call npm install
if %errorlevel% neq 0 (
    popd
    echo [ERROR] Failed to install frontend npm dependencies.
    pause
    exit /b 1
)
popd

echo.
echo [5/5] Checking .env configuration...
if not exist ".env" (
    copy ".env.example" ".env" >nul
    echo Created .env from .env.example.
    echo IMPORTANT: Open .env and paste your GEMINI_API_KEY from https://aistudio.google.com/
) else (
    echo .env already exists.
)

echo.
echo Setup complete! Run start.bat to launch ClipForge.
pause
