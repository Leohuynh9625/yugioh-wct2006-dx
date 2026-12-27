@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

echo ================================================================
echo   Yu-Gi-Oh! WCT 2006 HD — Tu Dong Tao Nhac Bang ACE-Step 1.5
echo ================================================================
echo.
echo   [1] Tao nhanh 3 bai Duel goc (mr1_battle, keycard, climax)
echo       -> Game dung duoc ngay cho ca 3 Era (co fallback EQ)!
echo.
echo   [2] Tao du bo 11 bai (2 Menu + 3 Era x 3 Tang Duel)
echo.
echo   [3] Tao lai 1 bai cu the (ghi de)
echo.
set /p CHOICE="Chon che do (1/2/3): "

if "%CHOICE%"=="1" (
    python tools\generate_bgm_acestep.py --mode base3 --auto-start
) else if "%CHOICE%"=="2" (
    python tools\generate_bgm_acestep.py --mode full11 --auto-start
) else if "%CHOICE%"=="3" (
    echo.
    echo Cac ID hop le:
    echo   menu_main, menu_lounge
    echo   mr1_battle, mr1_keycard, mr1_climax
    echo   mr2_battle, mr2_keycard, mr2_climax
    echo   mr5_battle, mr5_keycard, mr5_climax
    echo.
    set /p TID="Nhap ID bai muon tao lai: "
    python tools\generate_bgm_acestep.py --only "%TID%" --force --auto-start
) else (
    echo Lua chon khong hop le.
)

echo.
pause
endlocal
