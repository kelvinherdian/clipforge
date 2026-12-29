@echo off
title Opus Local - Cek & Install Tools Dasar Windows
echo ====================================================
echo   Opus Local - Pengecekan Tools Dasar Windows
echo ====================================================
echo.

where python >nul 2>nul
if %errorlevel% neq 0 (
    echo [!] Python belum terpasang. Menginstal Python 3.12...
    winget install --id Python.Python.3.12 -e --source winget --accept-package-agreements --accept-source-agreements
) else (
    echo [OK] Python sudah terpasang.
)

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [!] Node.js belum terpasang. Menginstal Node.js LTS...
    winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements
) else (
    echo [OK] Node.js sudah terpasang.
)

where ffmpeg >nul 2>nul
if %errorlevel% neq 0 (
    echo [!] FFmpeg belum terpasang. Menginstal FFmpeg...
    winget install --id Gyan.FFmpeg -e --source winget --accept-package-agreements --accept-source-agreements
) else (
    echo [OK] FFmpeg sudah terpasang.
)

where git >nul 2>nul
if %errorlevel% neq 0 (
    echo [!] Git belum terpasang. Menginstal Git...
    winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements
) else (
    echo [OK] Git sudah terpasang.
)

echo.
echo ====================================================
echo Selesai! Jika ada tool yang baru saja diinstal,
echo tutup lalu buka ulang terminal atau Antigravity IDE.
echo ====================================================
pause
