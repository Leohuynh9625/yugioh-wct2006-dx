@echo off
setlocal
cd /d "%~dp0"

where python >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Python 3 is not installed or not in PATH.
    pause
    exit /b 1
)

echo Updating Yu-Gi-Oh! WCT 2006 HD card database, scripts and banlists...
echo (Close YuGiOh_WCT2006_HD.exe before updating to avoid file locks.)
echo.
python tools\run_card_update.py
set "RC=%errorlevel%"
echo.
if %RC% equ 0 (
    echo Update finished successfully! You can now launch YuGiOh_WCT2006_HD.exe.
) else (
    echo Update failed with exit code %RC%. Previous data was restored automatically.
)
pause
exit /b %RC%
