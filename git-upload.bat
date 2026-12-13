@echo off
cd /d "%~dp0"
set "GIT_EXE=git"
if exist "C:\Program Files\Git\cmd\git.exe" set "GIT_EXE=C:\Program Files\Git\cmd\git.exe"

echo ==========================================
echo   PLEATED. — One-Click GitHub Upload
echo ==========================================
echo.

"%GIT_EXE%" add .
"%GIT_EXE%" commit -m "Update pleated (%date% %time%)"
"%GIT_EXE%" push origin main

echo.
if %errorlevel% equ 0 (
    echo [SUCCESS] Uploaded to GitHub! Vercel will deploy automatically.
) else (
    echo [NOTICE] Nothing new to upload or push encountered an issue.
)
echo.
pause
