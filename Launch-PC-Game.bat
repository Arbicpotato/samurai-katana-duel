@echo off
title Samurai Showdown: PC Game Launcher
cd /d "%~dp0"

echo =============================================================
echo   SAMURAI SHOWDOWN: MOTION KATANA DUEL (PC APP)
echo =============================================================
echo Starting local game server...

:: Start Node.js server in the background
start /B node server.js

:: Wait for server to initialize
timeout /t 2 /nobreak >nul

echo Launching game window in Standalone App Mode...

:: Check Edge in Program Files (x86)
if exist "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" (
    start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --app="http://localhost:3000" --start-fullscreen
    goto :RUNNING
)

:: Check Edge in 64-bit Program Files
if exist "C:\Program Files\Microsoft\Edge\Application\msedge.exe" (
    start "" "C:\Program Files\Microsoft\Edge\Application\msedge.exe" --app="http://localhost:3000" --start-fullscreen
    goto :RUNNING
)

:: Check Chrome in Program Files
if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" (
    start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --app="http://localhost:3000" --start-fullscreen
    goto :RUNNING
)

:: Check Chrome in Program Files (x86)
if exist "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" (
    start "" "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" --app="http://localhost:3000" --start-fullscreen
    goto :RUNNING
)

:: Universal Windows fallback (opens default browser directly to URL)
start "" "http://localhost:3000"

:RUNNING
echo.
echo =============================================================
echo  Game is running!
echo  PC Game URL: http://localhost:3000
echo  Press any key to stop the game server...
echo =============================================================
pause >nul

:: Clean shutdown of node process
taskkill /F /IM node.exe >nul 2>&1
