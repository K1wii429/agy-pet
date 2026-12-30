$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$AppDir = Join-Path $RepoRoot 'app'
$WatcherExe = Join-Path $AppDir 'AgyPetWatcher.exe'
$TaskName = 'AgyPetWatcher'
$PluginDest = Join-Path $env:USERPROFILE '.gemini\config\plugins\agy-pet'
$DataDir = Join-Path $env:LOCALAPPDATA 'agy-pet'
$BridgePath = Join-Path $DataDir 'bridge.json'

# 1. Stop watcher
if (Test-Path $WatcherExe) {
  & $WatcherExe --stop 2>$null
  Start-Sleep -Milliseconds 400
}

# 2. Gracefully quit running pet to avoid ghost tray icons
if (Test-Path $BridgePath) {
  try {
    $bridge = Get-Content -Raw $BridgePath | ConvertFrom-Json
    if ($bridge.port -and $bridge.token) {
      Invoke-WebRequest -Method Post -Uri "http://127.0.0.1:$($bridge.port)/v1/follow/quit" -Headers @{ 'X-Agpet-Token' = "$($bridge.token)" } -TimeoutSec 2 -UseBasicParsing | Out-Null
      Start-Sleep -Milliseconds 600
    }
  } catch {
    # Pet not running
  }
}

# 3. Unregister Scheduled Task
$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Host "[agy-pet] Removed Scheduled Task '$TaskName'." -ForegroundColor Yellow
}

# 4. Remove Antigravity plugin
if (Test-Path $PluginDest) {
  Remove-Item -Recurse -Force $PluginDest
  Write-Host "[agy-pet] Removed plugin at $PluginDest." -ForegroundColor Yellow
}

Write-Host '[agy-pet] Uninstall complete. Your downloaded Petdex skins in ~/.petdex/pets/ were kept untouched.' -ForegroundColor Green
