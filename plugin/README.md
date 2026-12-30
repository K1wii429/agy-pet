# agy-pet

面向 Windows 版 **Google Antigravity** 的极简桌面宠物插件，直接支持 **Petdex 开源社区** 的 5,400+ 款像素宠物外观。

开源仓库：[https://github.com/K1wii429/agy-pet](https://github.com/K1wii429/agy-pet)

## 核心特性

- **画面极简**：桌面上只保留桌宠本体和底部小状态标签，没有数据看板、费用报表和聊天弹窗。
- **悬停按需看额度**：鼠标挪到桌宠上浮出半透明玻璃气泡，展示当前 **Gemini 周额度**、**5 小时额度**进度环以及正在处理的任务数。
- **双击或点选回任务**：双击桌宠直接切回 Antigravity 当前活跃任务窗口；点击气泡里的任务数可展开运行中任务列表，点击直达对应会话。
- **默认桌宠**：内置原创 Gemini 风格 Q 版 **星辉小龙娘**（标准 `8×9` 透明精灵表，9 组完整动作，支持完全离线使用）。
- **Petdex 社区与个性动作适配**：内置图库支持浏览和下载 5,400+ 款 Petdex 社区像素宠物，原生渲染 `8×9` / `8×11` 精灵表，也兼容单张透明角色图，支持拖动倾斜摆动、闲置自主散步与右键动作预览。
- **随 Antigravity 自动启停**：打开 Antigravity 自动启动，关闭 5 秒后自动退出，可通过托盘随时隐藏或开启。
- **内置检查更新**：启动后静默检查仓库新提交，支持通过托盘菜单、右键菜单、`./scripts/update.ps1` 或对话技能一键拉取并无损升级。

## 插件包含内容

- **Hooks (`hooks.json`)**：监听 `SessionStart`、`PreInvocation`、`PostInvocation`、`PostToolUse` 与 `Stop` 生命周期事件，实时同步后台任务状态。
- **Skill (`petdex-pet`)**：在 Antigravity 对话中发送 Petdex 宠物名、ZIP 包或任意角色图，即可自动打包并热切到桌面，也可直接控制桌宠显隐和打开外观图库。

在仓库根目录运行 `./scripts/install.ps1` 即可自动安装本插件到 `~/.gemini/config/plugins/agy-pet/`。
