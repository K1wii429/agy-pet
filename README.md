<div align="center">
  <img src="plugin/assets/logo.svg" alt="agy-pet logo" width="72" height="72" />
  <h1>agy-pet</h1>
  <p>
    A minimal desktop pet plugin for <strong>Google Antigravity</strong> on Windows with real-time background task tracking and native support for <strong>5,400+ open-source Petdex community skins</strong>.
  </p>

  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square" alt="License: MIT" /></a>
    <img src="https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011-0078D6?style=flat-square&logo=windows&logoColor=white" alt="Platform: Windows 10 | 11" />
    <img src="https://img.shields.io/badge/Node.js-%3E%3D22-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 22" />
    <img src="https://img.shields.io/badge/Electron-45-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron 45" />
    <a href="https://petdex.dev"><img src="https://img.shields.io/badge/Petdex-5%2C400%2B%20Skins-6366F1?style=flat-square" alt="Petdex 5,400+ Skins" /></a>
  </p>

  <p>
    <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
  </p>

  <p>
    <a href="#license">License</a> ·
    <a href="#features">Features</a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="#updating">Updating</a> ·
    <a href="https://github.com/K1wii429/agy-pet/issues/new">Report Bug</a> ·
    <a href="https://github.com/K1wii429/agy-pet/issues/new">Request Feature</a>
  </p>
</div>

<details>
  <summary><strong>Table of Contents</strong></summary>

- [License](#license)
- [Overview](#overview)
- [Features](#features)
- [Live Task Tracking](#live-task-tracking)
- [Default Pet](#default-pet)
- [Skins & Custom Actions](#skins--custom-actions)
- [Requirements & Support](#requirements--support)
- [Quick Start](#quick-start)
  - [Installation](#installation)
  - [Usage](#usage)
  - [Updating](#updating)
  - [Uninstalling](#uninstalling)
- [Configuration & Data Paths](#configuration--data-paths)
- [Project Structure](#project-structure)
- [Contributing & Support](#contributing--support)
- [Acknowledgements](#acknowledgements)

</details>

## License

Distributed under the **MIT License**, covering the source code and the built-in Starlight Dragon Girl mascot artwork. See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for full license terms and upstream MIT attributions. No third-party Petdex community pets are bundled in this repository; skins downloaded through Petdex remain subject to each creator's respective license.

## Overview

When Google Antigravity runs long-running agent tasks in the background, switching to other windows makes it easy to miss when a task completes or stalls. Most desktop pets clutter the screen with sidebars, token charts, billing dashboards, and floating chat windows.

**agy-pet** keeps only a quiet desktop companion in the corner: it animates while Antigravity works, alerts you when a task finishes or fails, jumps straight back to the target conversation on double-click, and connects directly to the open-source [Petdex](https://petdex.dev) community so you can switch appearances anytime.

<div align="center">
  <img src="docs/assets/preview-dragon-girl.png" alt="Default pet: Starlight Dragon Girl" width="260" />
</div>

## Features

- **Minimal desktop overlay:** Renders only the pet and a compact bottom status pill. Hidden from both the Windows taskbar and `Alt+Tab` via Win32 `WS_EX_TOOLWINDOW`.
- **On-demand quota HUD:** Hover over the pet to reveal a frosted glass bubble displaying color-coded progress rings for your **Gemini weekly quota** and **5-hour quota**, paired with a live running-task counter.
- **Direct task jump-back:** Double-click the pet to focus the active Antigravity window. When multiple tasks run concurrently, click the running-task counter to open a conversation list and jump straight to any task.
- **Automatic lifecycle sync:** A lightweight Windows watcher launches the pet when Antigravity opens and exits cleanly 5 seconds after Antigravity shuts down. Toggle visibility anytime from the system tray.
- **Petdex community & offline default:** Browse and install from **5,400+ Petdex community skins** directly in-app, or run completely offline with the built-in Starlight Dragon Girl mascot.
- **Built-in updater:** Silently checks the repository for new commits and supports one-click updates from the tray menu, right-click menu, PowerShell script, or Antigravity chat.

## Live Task Tracking

The plugin combines Antigravity lifecycle hooks (`SessionStart`, `PreInvocation`, `PostInvocation`, `PostToolUse`, `Stop`) with incremental local session log reading, consuming zero extra tokens.

| Background State | Pet Behavior |
| --- | --- |
| Thinking, reading, or browsing | Plays the thinking/review animation with a live status label |
| Writing code or running commands | Plays the working animation continuously during tool execution |
| Waiting for user input | Switches to the waiting animation with a subtle prompt label |
| Task completed | Plays the celebration jump animation and displays a completion badge |
| Execution error | Plays the panicked animation with a red alert badge |
| Idle | Breathes and blinks quietly, naps after extended idle time, or strolls along the screen edge |

## Default Pet

**agy-pet** ships with an original offline mascot: a Gemini-inspired chibi **Starlight Dragon Girl** (`antigravity-chibi`).

She is packed as a standard Petdex **8×9 (`1536×1872`, `192×208` per frame)** lossless transparent WebP sprite sheet with all 9 animation rows:

<div align="center">
  <img src="docs/assets/preview-spritesheet.png" alt="Starlight Dragon Girl 9-row sprite sheet" width="620" />
</div>

- Idle breathing and natural blinking
- Symmetrical left and right running cycles for autonomous idle strolling
- Greeting wave and celebratory jump loops
- Sleeping, error alert, working, and thinking animations

## Skins & Custom Actions

### Petdex Open-Source Community

Right-click the pet and select **Petdex Gallery** to search **5,400+ community pixel pets**, preview animations live, open source links on `petdex.dev`, and install any skin with one click.

- Uses the standard `~/.petdex/pets/` directory, so pets installed via the Petdex CLI are detected automatically.
- Downloaded skins and the built-in mascot work completely offline once saved.

### Custom Action Adaptation

- **Native sprite sheet rendering:** Renders standard Petdex `8×9` (v1) and `8×11` (v2) sprite sheets directly on HTML5 Canvas without manual conversion.
- **Single-image compatibility:** Importing any transparent PNG or WebP character image automatically enables smooth breathing, state reactions, and velocity-based drag tilt.
- **Interactive controls:** Dragging tilts the pet dynamically with cursor velocity, autonomous strolling can be toggled anytime, and the right-click **Action Preview** menu lets you test every animation row and walk direction.
- **Chat-to-pet skill (`petdex-pet`):** Send a Petdex pet name, URL, `.zip` bundle, or custom character image directly in Antigravity chat to package and hot-swap it onto your desktop.

## Requirements & Support

### Platform Compatibility

| Platform | Status | Notes |
| --- | --- | --- |
| Windows 10 / 11 (x64) | Supported | Full feature support including auto-follow watcher and taskbar hiding |
| macOS | Not yet supported | Contributions welcome for native window focus and lifecycle watcher |
| Linux | Not yet supported | Contributions welcome for X11/Wayland overlay and window focus |

### Prerequisites

- **Google Antigravity** (Desktop, IDE, or CLI)
- **Node.js** `>= 22` (includes `npm`)
- **Git** (required for cloning and in-app updates)
- **.NET Framework 4.0** (pre-installed on Windows 10 / 11, used to compile `AgyPetWatcher.exe` locally)

### Built With

Electron 45 · React 19 · TypeScript 5.7 · Tailwind CSS 3.4 · electron-vite 2.3 · sql.js

## Quick Start

### Installation

```powershell
git clone https://github.com/K1wii429/agy-pet.git
cd agy-pet
npm install
npm run build
./scripts/install.ps1
```

The install script builds the lightweight Windows watcher (`AgyPetWatcher.exe`), registers the interactive `AgyPetWatcher` scheduled task, and installs the plugin into `%USERPROFILE%\.gemini\config\plugins\agy-pet`.

> **Tip:** If the plugin does not appear immediately in Antigravity's Plugins panel, restart Antigravity once.

### Usage

| Action | Result |
| --- | --- |
| **Hover** over pet | Show Gemini weekly / 5-hour quota rings and running task count |
| **Click task count** in hover bar | Expand running conversation titles and click any item to focus it |
| **Double-click** pet | Jump directly to the active Antigravity task window |
| **Drag** pet | Reposition anywhere on screen with velocity tilt |
| **Right-click** pet | Open Petdex Gallery, switch skins, preview actions, scale, toggle stroll, or check updates |
| **Left-click** tray icon | Toggle pet visibility on or off |

### Updating

Whenever new commits are pushed to this repository, update using any of the following methods. Your settings (`%LOCALAPPDATA%\agy-pet\settings.json`) and downloaded Petdex skins (`~/.petdex/pets/`) are preserved.

- **Tray or right-click menu:** The pet checks for updates silently 15 seconds after launch and every 6 hours. Click **Check for Updates** to view recent commits and apply the update in one click.
- **Command line:** Run `./scripts/update.ps1` or `npm run update` from the repository root.
- **Antigravity chat:** Ask Antigravity to check for or apply an `agy-pet` update via the bundled `petdex-pet` skill.

### Uninstalling

```powershell
./scripts/uninstall.ps1
```

This gracefully stops the pet and watcher, removes the `AgyPetWatcher` scheduled task, and deletes the Antigravity plugin folder while leaving your downloaded pets in `~/.petdex/pets/` intact.

## Configuration & Data Paths

| Path / Variable | Purpose |
| --- | --- |
| `%LOCALAPPDATA%\agy-pet\` | Local runtime data (`settings.json`, `bridge.json`, `install.json`, `spool.jsonl`) |
| `%USERPROFILE%\.petdex\pets\` | Installed Petdex community skins and custom pets |
| `%USERPROFILE%\.gemini\config\plugins\agy-pet\` | Installed Antigravity plugin (hooks, scripts, and `petdex-pet` skill) |
| `AGY_PET_DATA_DIR` | Optional override for the local runtime data directory |
| `AGY_PET_APP_DIR` / `AGY_PET_REPO_DIR` | Optional overrides for the Electron app and Git repository directories |
| `AGY_PET_TASK_NAME` | Optional override for the Windows Scheduled Task name (default: `AgyPetWatcher`) |

## Project Structure

```text
agy-pet/
├── app/          # Electron desktop pet (React + TypeScript + Canvas sprite renderer)
├── plugin/       # Antigravity plugin bundle (lifecycle hooks + petdex-pet skill)
├── watcher/      # Lightweight C# Windows watcher (auto-start, auto-exit, taskbar helper)
├── scripts/      # PowerShell scripts (install.ps1, update.ps1, uninstall.ps1)
└── docs/assets/  # Mascot showcase and sprite sheet previews
```

## Contributing & Support

Contributions, bug reports, and feature requests are welcome.

1. Fork the repository and create a feature branch (`git checkout -b feat/your-feature`).
2. Develop and verify locally:
   ```powershell
   npm run dev        # Start Electron in development mode
   npm run typecheck  # Run TypeScript checks for main and renderer
   npm run build      # Build production bundles
   ```
3. Commit your changes and open a Pull Request.

For bugs or ideas, please open an issue on [GitHub Issues](https://github.com/K1wii429/agy-pet/issues).

## Acknowledgements

- [Mobai-LL/antigravity-desktop-pet](https://github.com/Mobai-LL/antigravity-desktop-pet) (MIT License) — Window focus utilities, local Antigravity session log parsing, and local quota reading logic.
- [crafter-station/petdex](https://github.com/crafter-station/petdex) (MIT License) — Public Petdex gallery manifest API and `8×9` / `8×11` sprite sheet animation specification.

> **Disclaimer:** `agy-pet` is an independent, community-maintained open-source project and is not affiliated with, endorsed by, or sponsored by Google, Antigravity, Gemini, or Petdex.
