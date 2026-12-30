# agy-pet

[English](README.md) | [简体中文](README.zh-CN.md)

面向 Windows 版 **Google Antigravity** 的极简桌面宠物插件，直接支持 **Petdex 开源社区** 的 5,400+ 款像素宠物外观。

用 Antigravity 跑长任务时，切出去看网页经常忘了它跑完了没。市面上很多桌宠一打开就是半屏数据看板、费用账单和聊天弹窗，太占地方也太吵。**agy-pet** 只在屏幕角落留一个安静的小家伙：后台干活时动一动，跑完或报错提醒一下，双击就能切回对应任务窗口，想换皮肤时也能随时从 Petdex 社区挑一只换上。

![默认桌宠：星辉小龙娘](docs/assets/preview-dragon-girl.png)

## 核心特性

- **画面极简**：桌面上只保留桌宠本体和脚下一条小状态标签，没有常驻卡片，也不塞 Token 报表和聊天框。
- **悬停按需看额度**：鼠标挪到桌宠上，才会浮出一条半透明玻璃小气泡。左边用两个不同颜色的进度环显示当前 **Gemini 周额度** 和 **5 小时额度**，右边是正在处理的任务数。
- **双击或点选回任务**：双击桌宠立刻切回 Antigravity 当前活跃的任务窗口。同时跑多个任务时，点一下气泡里的任务数就能展开标题列表，想回哪个直接点。
- **随 Antigravity 自动启停**：自带轻量的 Windows 守护程序，打开 Antigravity 自动拉起桌宠，关掉 Antigravity 5 秒后自动退出。想暂时隐藏，点一下右下角托盘图标即可。

## 后台任务监听

插件通过 Antigravity 生命周期 Hook 加上本机日志增量读取同步状态，不消耗额外 Token：

| 后台状态 | 桌宠反馈 |
| --- | --- |
| 思考或查资料 | 切到思考动作，底部标签实时提示 |
| 写代码或跑终端 | 切到工作动作，跟着工具执行持续活动 |
| 任务完成 | 开心跳起来，右上角亮起完成角标 |
| 执行出错 | 切到慌张动作并亮起红色角标提醒 |
| 空闲发呆 | 轻轻呼吸眨眼，闲久了会打盹，或者自己在屏幕底边散步 |

## 默认桌宠

不想折腾下载源或者电脑断网也能直接用。程序内置了一套原创默认形象，是带 Gemini 极光配色和水晶龙角的 Q 版 **星辉小龙娘**。

它按 Petdex 标准的 **8×9（1536×1872）** 透明精灵表制作，9 组动作齐全：

![星辉小龙娘 9 行动作一览](docs/assets/preview-spritesheet.png)

- 待机呼吸和自然眨眼
- 左右对称侧身跑步（用于闲置自主散步）
- 开心招手与欢呼跳跃
- 闭眼打盹和出错慌张，外加工作与思考两套任务动作

## 外观与动作扩展

### Petdex 开源社区适配

右键桌宠打开 **挑选 Petdex 外观**，在内置图库里搜到喜欢的就能直接看动态预览，点一下下载到本地并切上桌面，覆盖社区里的 **5,400+ 款像素宠物**。

- 下载目录与 Petdex CLI 通用（`~/.petdex/pets/`），本机之前装过的宠物打开就能直接识别。
- 下载过的外观和内置小龙娘都完全支持离线切换。

### 个性动作适配

- **原生读表**：直接用 Canvas 渲染 Petdex 的 `8×9`（v1）和 `8×11`（v2）精灵表，不需要手动转码。
- **单张图兼容**：就算只放一张普通的透明背景角色图，程序也会自动补上呼吸浮动和状态反馈，拖动时同样会跟着倾斜摆动。
- **日常小交互**：拖动桌宠时会随鼠标速度自然摆动，闲置时可开启自主左右散步。右键菜单里的 **动作预览** 支持随时单独查看每个动作和左右散步朝向。
- **对话里直接换皮**：插件自带 `petdex-pet` 技能，把 Petdex 宠物名、ZIP 包或者任意角色图直接发到 Antigravity 对话里，就能自动打包并热切到桌面。

## 快速开始

支持 Windows 10 / 11，需要提前安装 Node.js 22+ 和 Google Antigravity。

```powershell
git clone https://github.com/K1wii429/agy-pet.git
cd agy-pet
npm install
npm run build
```

运行安装脚本，注册 Antigravity 插件和自动启停守护：

```powershell
./scripts/install.ps1
```

## 更新版本

仓库有新提交后，可通过以下任意方式更新，个人设置和已下载的 Petdex 外观会完整保留：

- **托盘或右键菜单更新**：桌宠启动后会自动静默检查新版本，右键桌宠或托盘图标点击 **检查更新** 即可一键拉取、构建并重启。
- **命令行更新**：在仓库目录运行 `./scripts/update.ps1` 或 `npm run update`。
- **对话里更新**：直接在 Antigravity 对话中让 `petdex-pet` 技能检查或执行更新。

## 目录结构

```text
agy-pet/
├── app/          # Electron 极简桌宠本体（React + TypeScript + Canvas 精灵渲染）
├── plugin/       # Antigravity 插件包（生命周期 Hook + petdex-pet 技能）
├── watcher/      # Windows 轻量守护程序源码（随 Antigravity 自动启停）
├── scripts/      # 安装、更新与卸载脚本（install.ps1 / update.ps1 / uninstall.ps1）
└── docs/assets/  # 展示截图与默认形象预览
```

## 开源协议与致谢

本项目代码和内置的星辉小龙娘形象均采用 **MIT License** 开源。

- 窗口聚焦、本机会话日志读取和本地额度读取改自 [Mobai-LL/antigravity-desktop-pet](https://github.com/Mobai-LL/antigravity-desktop-pet)（MIT License）。
- 外观图库接口与 `8×9` / `8×11` 精灵表格式基于 [crafter-station/petdex](https://github.com/crafter-station/petdex)（MIT License）公开规范。

> 说明：本项目为个人维护的社区开源项目，与 Google、Antigravity、Gemini 及 Petdex 均无官方隶属关系。仓库不包含任何第三方社区宠物素材，通过 Petdex 图库下载的宠物版权归各自作者所有。
