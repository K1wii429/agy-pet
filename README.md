# agy-pet

[English](README.md) | [简体中文](README.zh-CN.md)

A minimal desktop pet plugin for **Google Antigravity** on Windows, with built-in support for **5,400+ community pixel pets from the open-source Petdex gallery**.

When Antigravity runs a long task in the background, it is easy to switch to another window and forget to check back. Most desktop pets come packed with token dashboards, billing charts, and floating chat panels that take up half the screen. **agy-pet** keeps only a quiet companion in the corner: it animates while your agent works, nudges you when a task finishes or errors, jumps straight back to that exact task on double-click, and lets you swap skins from the Petdex community anytime.

![Default pet: Starlight Dragon Girl](docs/assets/preview-dragon-girl.png)

## Features

- **Minimal by design:** Only the pet and a small status pill stay on your desktop. No side panels, no billing charts, and no floating chat windows.
- **Hover for live quota:** Moving your cursor over the pet reveals a compact frosted bar with two color-coded rings for your **Gemini weekly and 5-hour quota**, plus a live running-task count.
- **Jump straight back to tasks:** Double-click the pet to focus the active Antigravity window. When multiple tasks are running, click the task count in the hover bar to pick which conversation to open.
- **Auto-start and auto-exit:** A lightweight Windows watcher launches the pet when Antigravity opens and exits cleanly 5 seconds after Antigravity closes. You can hide or show it anytime from the system tray.

## Live Task Tracking

The plugin listens to Antigravity lifecycle hooks and reads local session logs incrementally, without spending extra tokens:

| Agent State | Pet Behavior |
| --- | --- |
| Thinking or reading | Switches to its thinking animation with a live status label |
| Editing files or running commands | Plays its working animation continuously during tool runs |
| Completed | Jumps to celebrate and displays a check badge until you return |
| Error | Plays its panicked animation with a red alert badge |
| Idle | Breathes quietly, naps after a while, or strolls along the bottom edge of the screen |

## Default Pet

**agy-pet** works completely offline out of the box with an original built-in mascot: a Gemini-styled chibi **Starlight Dragon Girl**.

She ships as a standard **8×9 (`1536×1872`)** transparent sprite sheet covering all 9 Petdex animation rows:

![Starlight Dragon Girl 9-row sprite sheet](docs/assets/preview-spritesheet.png)

- Idle breathing and natural blinking
- Symmetrical left and right running cycles for autonomous strolling
- Waving hello and celebratory jumping
- Sleeping and error reactions, plus dedicated working and thinking loops

## Skins & Custom Actions

### Petdex Open-Source Community

Right-click the pet and open **Petdex Gallery** to search **5,400+ community pets**, watch live previews, and download one straight to your desktop via the public Petdex manifest.

- Installed pets are stored in `~/.petdex/pets/`, so anything installed with the Petdex CLI is recognized automatically.
- Downloaded skins and the built-in default mascot all support offline switching.

### Custom Action Adaptation

- **Native sprite sheets:** Renders standard `8×9` (v1) and `8×11` (v2) Petdex sprite sheets directly on Canvas with no conversion required.
- **Single-image fallback:** Drop in a plain transparent character image and it still gets smooth breathing, state reactions, and velocity-based drag tilt.
- **Interactive polish:** Dragging tilts the pet naturally with cursor speed. Idle strolling can be toggled anytime. The right-click **Action Preview** menu lets you inspect every animation row and walk direction on demand.
- **Chat-to-pet skill:** Using the bundled `petdex-pet` skill, send a Petdex pet name, a zip archive, or any character image directly in Antigravity chat to pack and hot-swap it onto your desktop.

## Quick Start

Requires Windows 10 / 11, Node.js 22+, and Google Antigravity.

```powershell
git clone https://github.com/K1wii429/agy-pet.git
cd agy-pet
npm install
npm run build
```

Run the setup script to register the Antigravity plugin and auto-follow watcher:

```powershell
./scripts/install.ps1
```

## Updating

Whenever new commits land on this repository, update in any of three ways without losing your settings or downloaded Petdex skins:

- **Tray or right-click menu:** The pet checks silently for new commits on startup. Click **Check for Updates** in the system tray or right-click menu to pull, rebuild, sync the plugin, and relaunch.
- **Command line:** Run `./scripts/update.ps1` or `npm run update` inside the repo directory.
- **In chat:** Ask Antigravity to check for or apply an `agy-pet` update via the bundled `petdex-pet` skill.

## Project Structure

```text
agy-pet/
├── app/          # Electron desktop pet (React + TypeScript + Canvas sprite renderer)
├── plugin/       # Antigravity plugin bundle (lifecycle hooks + petdex-pet skill)
├── watcher/      # Lightweight Windows watcher (auto-start / auto-exit with Antigravity)
├── scripts/      # Install, update, and uninstall PowerShell scripts
└── docs/assets/  # Screenshots and default mascot previews
```

## License & Credits

Source code and the built-in Starlight Dragon Girl art are released under the **MIT License**.

- Window focus, local session log parsing, and local quota reading are adapted from [Mobai-LL/antigravity-desktop-pet](https://github.com/Mobai-LL/antigravity-desktop-pet) (MIT License).
- Gallery manifest integration and the `8×9` / `8×11` sprite sheet format follow [crafter-station/petdex](https://github.com/crafter-station/petdex) (MIT License).

> Note: This is an independent community project and is not affiliated with Google, Antigravity, Gemini, or Petdex. No third-party Petdex pets are bundled in this repository. Community artwork downloaded through Petdex remains subject to each creator's license.
