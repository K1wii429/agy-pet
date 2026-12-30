param(
  [switch]$Force,
  [switch]$CheckOnly,
  [switch]$PauseOnError
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$AppDir = Join-Path $RepoRoot 'app'
$WatcherExe = Join-Path $AppDir 'AgyPetWatcher.exe'
$DataDir = Join-Path $env:LOCALAPPDATA 'agy-pet'
$BridgePath = Join-Path $DataDir 'bridge.json'

function Invoke-Update {
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw 'Git is required to update agy-pet.'
  }

  Push-Location $RepoRoot
  try {
    if (-not (Test-Path (Join-Path $RepoRoot '.git'))) {
      throw "No .git directory found at $RepoRoot."
    }

    $env:GIT_TERMINAL_PROMPT = '0'
    $branch = (git rev-parse --abbrev-ref HEAD).Trim()
    if (-not $branch -or $branch -eq 'HEAD') {
      $branch = 'main'
    }

    if (-not $CheckOnly) {
      Write-Host "[agy-pet] Checking origin/$branch for updates..." -ForegroundColor Cyan
    }
    git fetch --quiet origin $branch
    if ($LASTEXITCODE -ne 0) {
      throw "Failed to fetch origin/$branch."
    }

    $localSha = (git rev-parse HEAD).Trim()
    $remoteSha = (git rev-parse "origin/$branch").Trim()
    $behindCount = [int]((git rev-list --count "HEAD..origin/$branch").Trim())

    if ($CheckOnly) {
      $commits = @()
      if ($behindCount -gt 0) {
        $commits = @(git log --pretty=format:"%h %s" "HEAD..origin/$branch" -n 5)
      }
      $summary = [ordered]@{
        ok = $true
        hasUpdate = ($behindCount -gt 0)
        branch = $branch
        currentCommit = $localSha.Substring(0, 7)
        latestCommit = $remoteSha.Substring(0, 7)
        behindCount = $behindCount
        commits = $commits
      }
      $summary | ConvertTo-Json -Depth 4
      return
    }

    if ($behindCount -eq 0 -and -not $Force) {
      Write-Host "[agy-pet] Already up to date ($($localSha.Substring(0, 7)))." -ForegroundColor Green
      return
    }

    $dirty = git status --porcelain
    if ($dirty -and -not $Force) {
      throw "Working tree has local uncommitted changes. Commit or stash them first, or rerun with -Force."
    }

    $changedFiles = @()
    if ($behindCount -gt 0) {
      $changedFiles = @(git diff --name-only "HEAD..origin/$branch")
      Write-Host "[agy-pet] Pulling $behindCount new commit(s) ($($localSha.Substring(0, 7)) -> $($remoteSha.Substring(0, 7)))..." -ForegroundColor Cyan
      git pull --ff-only origin $branch
      if ($LASTEXITCODE -ne 0) {
        throw "git pull --ff-only failed. Resolve local branch divergence manually."
      }
    }

    # Stop watcher and quit pet gracefully to avoid ghost tray icons
    if (Test-Path $WatcherExe) {
      & $WatcherExe --stop 2>$null
      Start-Sleep -Milliseconds 400
    }
    if (Test-Path $BridgePath) {
      try {
        $bridge = Get-Content -Raw $BridgePath | ConvertFrom-Json
        if ($bridge.port -and $bridge.token) {
          Invoke-WebRequest -Method Post -Uri "http://127.0.0.1:$($bridge.port)/v1/follow/quit" -Headers @{ 'X-Agpet-Token' = "$($bridge.token)" } -TimeoutSec 2 -UseBasicParsing | Out-Null
          Start-Sleep -Milliseconds 700
        }
      } catch {
        # Pet not running
      }
    }

    # Reinstall dependencies if package manifests changed or node_modules missing
    $depsChanged = $changedFiles | Where-Object { $_ -match '^app/package(-lock)?\.json$' }
    Push-Location $AppDir
    try {
      if ($depsChanged -or -not (Test-Path (Join-Path $AppDir 'node_modules'))) {
        Write-Host '[agy-pet] Installing updated dependencies...' -ForegroundColor Cyan
        npm install
        if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
      }
      Write-Host '[agy-pet] Rebuilding Electron app...' -ForegroundColor Cyan
      npm run build
      if ($LASTEXITCODE -ne 0) { throw 'npm run build failed.' }
    } finally {
      Pop-Location
    }

    # Recompile watcher, sync Antigravity plugin, and restart Scheduled Task
    Write-Host '[agy-pet] Syncing watcher and Antigravity plugin...' -ForegroundColor Cyan
    & (Join-Path $PSScriptRoot 'install.ps1') -SkipBuild

    $newSha = (git rev-parse --short HEAD).Trim()
    Write-Host "[agy-pet] Updated successfully to $newSha!" -ForegroundColor Green
  } finally {
    Pop-Location
  }
}

try {
  Invoke-Update
} catch {
  Write-Host "[agy-pet] Update failed: $($_.Exception.Message)" -ForegroundColor Red
  if ($PauseOnError) {
    Write-Host 'Press Enter to close...' -ForegroundColor Yellow
    Read-Host | Out-Null
  }
  exit 1
}
