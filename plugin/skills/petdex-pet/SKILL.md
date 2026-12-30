---
name: petdex-pet
description: 将用户上传的 Petdex 精灵图、宠物压缩包、图库链接/名称或单张角色图快速制作并热切换到 agy-pet 极简桌宠中；也可启动桌宠、切换已安装外观、控制显隐或打开 Petdex 在线图库。当用户上传宠物形象、要求做成桌宠、换皮肤或管理桌宠时使用。
---

# agy-pet 桌宠制作与管理技能

本插件连接本地 `agy-pet` 桌面应用与通用宠物目录（`%USERPROFILE%\.petdex\pets\`）。
桌宠通过本地 Hook 与会话日志实时监听 Antigravity 任务，悬停显示 Gemini 周额度与 5 小时额度及运行中任务数，双击或点选任务即可返回对应的 Antigravity 任务窗口。

## 插件控制脚本

所有操作都可以通过插件目录内的控制脚本完成（零额外依赖）：

```powershell
$ctl = "$env:USERPROFILE\.gemini\config\plugins\agy-pet\scripts\petlite-ctl.cjs"
```

可用命令：
- 查看状态与已安装列表：`node $ctl status`
- 启动桌宠（若未运行）：`node $ctl launch`
- 开启显示桌宠：`node $ctl show`
- 隐藏桌宠到托盘：`node $ctl hide`
- 切换显示/隐藏：`node $ctl toggle`
- 打开 Petdex 在线图库窗口：`node $ctl gallery`
- 立刻切换到已安装宠物：`node $ctl select <slug>`
- 热重载本地宠物文件：`node $ctl reload`
- 检查仓库是否有新版本：`node $ctl check-update`
- 一键拉取最新代码并更新重装：`node $ctl update`
- 导入并立刻切换外观：`node $ctl import --source <本地图片/ZIP/Petdex链接或slug> --slug <英文标识> --name "<显示名>"`

## 处理用户上传形象的工作流

根据用户提供的素材类型选择对应路径：

### 1. 用户上传了 Petdex 精灵图（8×9 或 8×11 `.webp` / `.png`）或 Petdex `.zip` 包
1. 直接把文件传给 `import` 命令：
   ```powershell
   node $ctl import --source "<上传文件绝对路径>" --slug "<slug>" --name "<显示名>"
   ```
2. 桌宠的 `PetdexSprite.tsx` 会自动识别 `8x9`（v1）或 `8x11`（v2）网格，并将 Antigravity 任务动作映射到对应的 9 行动画。
3. 命令完成后会自动热切换，桌面上立即生效。

### 2. 用户提供了 Petdex 宠物名称、slug 或 `petdex.dev/pets/<slug>` 链接
1. 直接运行：
   ```powershell
   node $ctl import --source "<slug或链接>"
   ```
2. 脚本会从 `https://petdex.dev/api/manifest` 下载高清精灵图和 `pet.json` 到 `%USERPROFILE%\.petdex\pets\<slug>\`，并立刻切换。

### 3. 用户上传了单张角色图（`.png` / `.webp` / `.jpg`）
1. 先检查图片是否带纯色/白色背景（如果是不透明白底图，先做边缘连通域抠图去白底，保存为透明 `.png`）。
2. 如用户希望先立刻当桌宠用：直接用 `node $ctl import --source "<透明png路径>" --slug "<slug>" --name "<显示名>"`。桌宠的渲染引擎会自动识别非 8 列精灵图并启用单图动态呼吸、状态反馈与拖动倾斜效果。
3. 如用户希望进一步做成完整 8×9 多动作精灵图，可基于原图生成标准 `1536x1872`（8 列 × 9 行，每帧 `192x208`）透明精灵表后，再用 `import` 覆盖同名 `slug` 实现热更新。

## 验收要求

每次导入或切换完成后，必须确认 `petlite-ctl.cjs` 输出中 `switched.ok` 为 `true`，并向用户说明：
- 已保存的目录路径（`~/.petdex/pets/<slug>/`）
- 识别模式（8×9 / 8×11 多动作精灵图，或单图动态模式）
- 桌宠当前已实时切换生效，双击即可返回对应任务窗口
