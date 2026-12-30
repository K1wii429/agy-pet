<div align="center">
  <img src="plugin/assets/logo.svg" alt="agy-pet logo" width="72" height="72" />
  <h1>agy-pet</h1>
  <p>
    面向 Windows 版 <strong>Google Antigravity</strong> 的极简桌面宠物插件，支持实时后台任务监听与 <strong>Petdex 开源社区 5,400+ 款像素宠物外观</strong>。
  </p>

  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square" alt="License: MIT" /></a>
    <img src="https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011-0078D6?style=flat-square&logo=windows&logoColor=white" alt="Platform: Windows 10 | 11" />
    <img src="https://img.shields.io/badge/Node.js-%3E%3D22-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 22" />
    <img src="https://img.shields.io/badge/Electron-45-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron 45" />
    <a href="https://petdex.dev"><img src="https://img.shields.io/badge/Petdex-5%2C400%2B%20Skins-6366F1?style=flat-square" alt="Petdex 5,400+ Skins" /></a>
  </p>

  <p>
    <a href="README.md">English</a> · <strong>简体中文</strong>
  </p>

  <p>
    <a href="#开源协议">开源协议</a> ·
    <a href="#核心特性">核心特性</a> ·
    <a href="#快速开始">快速开始</a> ·
    <a href="#更新版本">更新版本</a> ·
    <a href="https://github.com/K1wii429/agy-pet/issues/new">反馈问题</a> ·
    <a href="https://github.com/K1wii429/agy-pet/issues/new">功能建议</a>
  </p>
</div>

<details>
  <summary><strong>目录导航</strong></summary>

- [开源协议](#开源协议)
- [项目简介](#项目简介)
- [核心特性](#核心特性)
- [后台任务监听](#后台任务监听)
- [默认桌宠](#默认桌宠)
- [外观与动作扩展](#外观与动作扩展)
- [环境要求与支持](#环境要求与支持)
- [快速开始](#快速开始)
  - [安装](#安装)
  - [使用方式](#使用方式)
  - [更新版本](#更新版本)
  - [卸载](#卸载)
- [配置与数据目录](#配置与数据目录)
- [目录结构](#目录结构)
- [参与贡献与支持](#参与贡献与支持)
- [致谢与声明](#致谢与声明)

</details>

## 开源协议

本项目源代码及内置的星辉小龙娘原创形象均采用 **MIT License** 开源，完整条款与上游开源声明见 [LICENSE](LICENSE) 和 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。本仓库不包含任何第三方 Petdex 社区宠物素材，通过 Petdex 图库下载的外观版权归各自作者所有。

## 项目简介

用 Google Antigravity 在后台跑长任务时，切到其他窗口经常容易错过任务完成或异常中断。市面上不少桌面宠物一打开就是大块数据看板、费用报表和聊天侧栏，很占视野。

**agy-pet** 只在屏幕角落留一只安静的极简桌宠：后台执行任务时实时反馈状态，任务结束或报错及时提醒，双击直接切回对应的 Antigravity 任务窗口，同时原生接入 [Petdex](https://petdex.dev) 开源社区，随时都能换上喜欢的像素宠物外观。

<div align="center">
  <img src="docs/assets/preview-dragon-girl.png" alt="默认桌宠：星辉小龙娘" width="260" />
</div>

## 核心特性

- **极简桌面形态**：只保留桌宠本体和底部小状态标签，没有常驻卡片、费用报表和悬浮聊天框，并通过 Win32 `WS_EX_TOOLWINDOW` 严格隐藏任务栏与 `Alt+Tab` 图标。
- **悬停按需看额度**：鼠标移到桌宠上才会浮出半透明玻璃气泡，左侧用双色进度环显示当前 **Gemini 周额度** 与 **5 小时额度**，右侧展示正在处理的任务数。
- **双击或点选直达任务**：双击桌宠立刻聚焦当前活跃的 Antigravity 窗口。同时跑多个任务时，点一下悬停气泡里的任务数即可展开标题列表，点击任意一条直接跳回对应会话。
- **随 Antigravity 自动启停**：内置轻量 Windows 守护程序，打开 Antigravity 自动启动桌宠，关闭 Antigravity 5 秒后优雅退出，右下角托盘随时可切换隐藏与显示。
- **Petdex 社区与离线默认形象**：应用内可直接浏览并安装 **5,400+ 款 Petdex 社区皮肤**，断网环境下也能直接使用内置的原创星辉小龙娘形象。
- **内置一键更新**：启动后静默检查仓库新提交，既能在托盘或右键菜单里一键无损升级，也可以通过命令行脚本或对话技能完成更新。

## 后台任务监听

插件结合 Antigravity 生命周期 Hook（`SessionStart`、`PreInvocation`、`PostInvocation`、`PostToolUse`、`Stop`）与本机会话日志增量读取来同步状态，不消耗额外 Token。

| 后台状态 | 桌宠反馈 |
| --- | --- |
| 思考、查资料或浏览网页 | 切换到思考动作，底部状态标签实时更新 |
| 写代码或运行终端命令 | 跟随工具调用持续播放工作动作 |
| 等待用户确认 | 切换到等待动作并提示当前需要确认 |
| 任务完成 | 播放欢呼跳跃动作，右上角亮起完成角标 |
| 执行出错 | 切换到慌张动作并亮起红色提醒角标 |
| 空闲待机 | 轻轻呼吸眨眼，闲置一段时间后会打盹，或沿屏幕底边自主散步 |

## 默认桌宠

**agy-pet** 内置了一套完全支持离线使用的原创默认形象：融合 Gemini 极光配色与水晶龙角的 Q 版 **星辉小龙娘**（`antigravity-chibi`）。

该形象按标准 Petdex **8×9（`1536×1872`，单帧 `192×208`）** 无损透明 WebP 精灵表制作，完整覆盖 9 组动作行：

<div align="center">
  <img src="docs/assets/preview-spritesheet.png" alt="星辉小龙娘 9 行动作精灵表" width="620" />
</div>

- 待机呼吸与自然眨眼
- 左右对称侧身跑步（用于闲置自主散步）
- 招手打招呼与欢呼跳跃
- 闭眼打盹与报错提醒，外加工作和思考两套任务动作

## 外观与动作扩展

### Petdex 开源社区

右键桌宠打开 **挑选 Petdex 外观**，即可搜索 **5,400+ 款社区像素宠物**，实时查看动态预览、打开 `petdex.dev` 详情页并一键下载切换到桌面。

- 共享标准宠物目录 `~/.petdex/pets/`，本机此前通过 Petdex CLI 安装过的宠物会自动识别。
- 下载到本地的外观和内置小龙娘均支持离线切换。

### 个性动作适配

- **原生精灵表渲染**：直接使用 HTML5 Canvas 渲染 Petdex 标准 `8×9`（v1）和 `8×11`（v2）精灵表，无需手动转码。
- **单张角色图兼容**：放入任意透明背景 PNG 或 WebP 角色图即可自动补全呼吸浮动、状态反馈与拖动倾斜效果。
- **细节交互与动作预览**：拖动桌宠时会根据鼠标移动速度自然倾斜摆动，闲置自主散步可随时开关，右键菜单里的 **动作预览** 支持逐项试看每个动作和左右散步朝向。
- **对话换皮技能（`petdex-pet`）**：直接在 Antigravity 对话中发送 Petdex 宠物名称或链接，也可以直接发 `.zip` 压缩包或单张角色图，即可自动打包并热切到桌面。

## 环境要求与支持

### 平台支持情况

| 平台 | 支持状态 | 说明 |
| --- | --- | --- |
| Windows 10 / 11 (x64) | 完整支持 | 支持自动启停守护程序、任务栏隐藏与全部交互功能 |
| macOS | 暂未支持 | 欢迎提交 PR 适配窗口聚焦与生命周期守护 |
| Linux | 暂未支持 | 欢迎提交 PR 适配 X11/Wayland 置顶浮层与窗口聚焦 |

### 运行前置要求

- **Google Antigravity**（桌面端、IDE 或 CLI）
- **Node.js** `>= 22`（自带 `npm`）
- **Git**（用于克隆仓库与内置检查更新）
- **.NET Framework 4.0**（Windows 10 / 11 系统自带，用于在本地编译 `AgyPetWatcher.exe`）

### 技术栈

Electron 45 · React 19 · TypeScript 5.7 · Tailwind CSS 3.4 · electron-vite 2.3 · sql.js

## 快速开始

### 安装

```powershell
git clone https://github.com/K1wii429/agy-pet.git
cd agy-pet
npm install
npm run build
./scripts/install.ps1
```

安装脚本会自动编译轻量守护程序（`AgyPetWatcher.exe`）、注册交互式计划任务 `AgyPetWatcher`，并将插件安装到 `%USERPROFILE%\.gemini\config\plugins\agy-pet`。

> **提示**：如果安装完成后 Antigravity 插件列表中没有立刻显示，重启一次 Antigravity 即可。

### 使用方式

| 操作 | 效果 |
| --- | --- |
| **鼠标悬停**在桌宠上 | 显示 Gemini 周额度与 5 小时额度进度环以及当前运行任务数 |
| **点击悬停气泡里的任务数** | 展开运行中的会话标题列表，点击任意任务直达对应窗口 |
| **双击**桌宠 | 立刻聚焦 Antigravity 当前活跃任务窗口 |
| **按住拖动**桌宠 | 自由调整屏幕位置并伴随鼠标速度倾斜摆动 |
| **右键**桌宠 | 打开 Petdex 图库与外观切换，也可预览动作、调整缩放或开关散步与检查更新 |
| **左键点击**托盘图标 | 快速切换显示或隐藏桌宠 |

### 更新版本

仓库有新提交后，可通过以下任意方式升级，个人设置（`%LOCALAPPDATA%\agy-pet\settings.json`）与已下载的 Petdex 外观（`~/.petdex/pets/`）都会完整保留：

- **托盘或右键菜单**：桌宠启动 15 秒后及每 6 小时自动静默检查新提交，点击 **检查更新** 即可查看更新日志，一键完成拉取构建、同步插件并重启。
- **命令行更新**：在仓库根目录运行 `./scripts/update.ps1` 或 `npm run update`。
- **对话技能更新**：直接在 Antigravity 对话中让内置的 `petdex-pet` 技能检查或执行更新。

### 卸载

```powershell
./scripts/uninstall.ps1
```

卸载脚本会优雅退出桌宠并停止守护程序，移除 `AgyPetWatcher` 计划任务与 Antigravity 插件目录，同时保留 `~/.petdex/pets/` 中已下载的外观文件。

## 配置与数据目录

| 目录或环境变量 | 说明 |
| --- | --- |
| `%LOCALAPPDATA%\agy-pet\` | 本地运行数据目录（`settings.json`、`bridge.json`、`install.json`、`spool.jsonl`） |
| `%USERPROFILE%\.petdex\pets\` | 已安装的 Petdex 社区皮肤与自定义宠物目录 |
| `%USERPROFILE%\.gemini\config\plugins\agy-pet\` | 已安装的 Antigravity 插件目录（Hook、脚本与 `petdex-pet` 技能） |
| `AGY_PET_DATA_DIR` | 可选，自定义本地运行数据目录 |
| `AGY_PET_APP_DIR` / `AGY_PET_REPO_DIR` | 可选，自定义 Electron 应用目录与 Git 仓库路径 |
| `AGY_PET_TASK_NAME` | 可选，自定义 Windows 计划任务名称（默认 `AgyPetWatcher`） |

## 目录结构

```text
agy-pet/
├── app/          # Electron 极简桌宠本体（React + TypeScript + Canvas 精灵渲染）
├── plugin/       # Antigravity 插件包（生命周期 Hook + petdex-pet 技能）
├── watcher/      # Windows C# 轻量守护程序源码（自动启停与任务栏隐藏辅助）
├── scripts/      # PowerShell 脚本（install.ps1、update.ps1、uninstall.ps1）
└── docs/assets/  # 默认形象与精灵表预览图
```

## 参与贡献与支持

欢迎提交 Issue 或 Pull Request 一起完善项目。

1. Fork 本仓库并创建功能分支（`git checkout -b feat/your-feature`）。
2. 本地开发与验证：
   ```powershell
   npm run dev        # 启动 Electron 开发模式
   npm run typecheck  # 运行主进程与渲染进程 TypeScript 检查
   npm run build      # 构建生产产物
   ```
3. 提交改动并发起 Pull Request。

遇到问题或有新想法，欢迎前往 [GitHub Issues](https://github.com/K1wii429/agy-pet/issues) 反馈。

## 致谢与声明

- [Mobai-LL/antigravity-desktop-pet](https://github.com/Mobai-LL/antigravity-desktop-pet)（MIT License）：窗口聚焦工具、本机 Antigravity 会话日志读取与本地额度读取逻辑。
- [crafter-station/petdex](https://github.com/crafter-station/petdex)（MIT License）：公开 Petdex 图库清单接口与 `8×9` / `8×11` 精灵表动画规范。

> **免责声明**：`agy-pet` 为个人维护的社区开源项目，与 Google、Antigravity、Gemini 及 Petdex 均无官方隶属、授权或赞助关系。
