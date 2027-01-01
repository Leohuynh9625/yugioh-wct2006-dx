@echo off
setlocal
cd /d "%~dp0"

where python >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Python 3 is not installed or not in PATH.
    echo For JS/CSS/HTML/JSON edits, you do NOT need Python: just run "Ultimate Masters Fanmade.exe" and press F5!
    echo For server.py / desktop_app.py edits, install Python 3 and run: pip install -r requirements.txt
    pause
    exit /b 1
)

python -c "import webview" >nul 2>&1
if %errorlevel% equ 0 (
    echo Launching native WebView2 window using live server.py...
    python desktop_app.py
    exit /b %errorlevel%
)

set "PORT=8766"
set "URL=http://127.0.0.1:%PORT%/"

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8766/api/health' -TimeoutSec 1; exit 0 } catch { exit 1 }"
if %errorlevel% neq 0 (
    start "WCT 2006 DX Dev Server" /min cmd /c "python server.py"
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
