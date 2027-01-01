param(
  [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$AppDir = Join-Path $RepoRoot 'app'
$PluginSrc = Join-Path $RepoRoot 'plugin'
$WatcherSrc = Join-Path $RepoRoot 'watcher\AgyPetWatcher.cs'
$WatcherExe = Join-Path $AppDir 'AgyPetWatcher.exe'
$TaskName = 'AgyPetWatcher'
$PluginDest = Join-Path $env:USERPROFILE '.gemini\config\plugins\agy-pet'
$DataDir = Join-Path $env:LOCALAPPDATA 'agy-pet'

Write-Host "[agy-pet] App directory: $AppDir" -ForegroundColor Cyan

# 1. Build Electron app if not built yet
$MainEntry = Join-Path $AppDir 'out\main\index.js'
if (-not $SkipBuild -and -not (Test-Path $MainEntry)) {
  Write-Host '[agy-pet] Building Electron app...' -ForegroundColor Cyan
  Push-Location $AppDir
  try {
    if (-not (Test-Path (Join-Path $AppDir 'node_modules'))) {
      npm install
    }
    npm run build
  } finally {
    Pop-Location
  }
}

# 1b. Ensure Electron runtime binary is downloaded (Electron 45+ does not run postinstall automatically)
$ElectronExe = Join-Path $AppDir 'node_modules\electron\dist\electron.exe'
$ElectronInstall = Join-Path $AppDir 'node_modules\electron\install.js'
if (-not (Test-Path $ElectronExe)) {
  if (-not (Test-Path $ElectronInstall)) {
    Push-Location $AppDir
    try {
      npm install
    } finally {
      Pop-Location
    }
  }
  if (Test-Path $ElectronInstall) {
    Write-Host '[agy-pet] Downloading Electron runtime...' -ForegroundColor Cyan
    Push-Location $AppDir
    try {
      node $ElectronInstall
      if ($LASTEXITCODE -ne 0) {
        throw "Failed to download Electron runtime (exit code $LASTEXITCODE)."
      }
    } finally {
      Pop-Location
    }
  }
}

# 2. Stop existing watcher cleanly before recompiling
if (Test-Path $WatcherExe) {
  & $WatcherExe --stop 2>$null
  Start-Sleep -Milliseconds 500
}
Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Get-Process -Name 'AgyPetWatcher' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 300
Get-Process -Name 'AgyPetWatcher' -ErrorAction SilentlyContinue | ForEach-Object {
  $_.WaitForExit(1500) | Out-Null
  if (-not $_.HasExited) {
    Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue
    $_.WaitForExit(1500) | Out-Null
  }
}

# 3. Compile lightweight Windows watcher with built-in .NET 4 csc.exe
$CscCandidates = @(
  "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe",
  "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe"
)
$CscPath = $CscCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $CscPath) {
  throw 'Could not find .NET Framework 4.0 csc.exe to build AgyPetWatcher.exe.'
}

Write-Host '[agy-pet] Compiling AgyPetWatcher.exe...' -ForegroundColor Cyan
& $CscPath /nologo /optimize+ /target:winexe "/out:$WatcherExe" "$WatcherSrc"
if ($LASTEXITCODE -ne 0) {
  throw "Failed to compile AgyPetWatcher.exe (exit code $LASTEXITCODE)."
}

# 4. Install Antigravity plugin
Write-Host "[agy-pet] Installing plugin to $PluginDest..." -ForegroundColor Cyan
if (Test-Path $PluginDest) {
  Remove-Item -Recurse -Force $PluginDest
}
New-Item -ItemType Directory -Path $PluginDest -Force | Out-Null
Copy-Item -Path (Join-Path $PluginSrc '*') -Destination $PluginDest -Recurse -Force

# Write install metadata so hooks, control scripts, and updater locate repoDir/appDir cleanly
New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
$InstallMeta = @{
  repoDir = $RepoRoot
  appDir = $AppDir
  watcherExe = $WatcherExe
  taskName = $TaskName
  installedAt = (Get-Date).ToString('o')
} | ConvertTo-Json -Depth 4
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $PluginDest 'install.json'), $InstallMeta, $Utf8NoBom)
[System.IO.File]::WriteAllText((Join-Path $DataDir 'install.json'), $InstallMeta, $Utf8NoBom)

# 5. Register interactive Scheduled Task for auto-start / auto-exit with Antigravity
Write-Host "[agy-pet] Registering Scheduled Task '$TaskName'..." -ForegroundColor Cyan
$Action = New-ScheduledTaskAction -Execute $WatcherExe -Argument "`"$AppDir`"" -WorkingDirectory $AppDir
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$Principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Principal $Principal -Settings $Settings -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName

Write-Host '[agy-pet] Installation complete! The pet will follow Antigravity automatically.' -ForegroundColor Green
Write-Host "[agy-pet] Plugin path: $PluginDest"
Write-Host "[agy-pet] Restart Antigravity once if the plugin does not appear immediately."
