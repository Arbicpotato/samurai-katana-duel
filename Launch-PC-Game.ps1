# Samurai Showdown 1-Click Desktop App Launcher
Set-Location $PSScriptRoot

Write-Host "=============================================================" -ForegroundColor Cyan
Write-Host "  SAMURAI SHOWDOWN: MOTION KATANA DUEL (STANDALONE PC APP)" -ForegroundColor Yellow
Write-Host "=============================================================" -ForegroundColor Cyan
Write-Host "Starting local game server..." -ForegroundColor Gray

$proc = Start-Process node -ArgumentList "server.js" -PassThru
Start-Sleep -Seconds 2

$edge86 = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$edge64 = "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
$chrome = "C:\Program Files\Google\Chrome\Application\chrome.exe"

if (Test-Path $edge86) {
    Start-Process $edge86 -ArgumentList '--app="http://localhost:3000"', '--start-fullscreen'
} elseif (Test-Path $edge64) {
    Start-Process $edge64 -ArgumentList '--app="http://localhost:3000"', '--start-fullscreen'
} elseif (Test-Path $chrome) {
    Start-Process $chrome -ArgumentList '--app="http://localhost:3000"', '--start-fullscreen'
} else {
    Start-Process "http://localhost:3000"
}

Write-Host "`nGame is active! Keep this window open while playing." -ForegroundColor Green
Write-Host "Press [ENTER] to stop the game server and exit..." -ForegroundColor Yellow
Read-Host

Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
