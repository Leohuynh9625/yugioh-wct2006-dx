@echo off
setlocal
cd /d "%~dp0"

if exist "%~dp0Ultimate Masters Fanmade.exe" (
    start "" "%~dp0Ultimate Masters Fanmade.exe"
    exit /b 0
)

if exist "%~dp0YuGiOh_WCT2006_HD.exe" (
    start "" "%~dp0YuGiOh_WCT2006_HD.exe"
    exit /b 0
)

set "PORT=8766"
set "URL=http://127.0.0.1:%PORT%/"

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8766/api/health' -TimeoutSec 1; exit 0 } catch { exit 1 }"
if %errorlevel% neq 0 (
    start "WCT 2006 DX Server" /min cmd /c "python server.py"
    timeout /t 2 /nobreak >nul
)

set "EDGE=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
set "CHROME=C:\Program Files\Google\Chrome\Application\chrome.exe"

if exist "%EDGE%" (
    start "" "%EDGE%" --app=%URL% --window-size=1600,940
) else if exist "%CHROME%" (
    start "" "%CHROME%" --app=%URL% --window-size=1600,940
) else (
    start "" "%URL%"
)
endlocal
