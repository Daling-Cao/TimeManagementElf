# 角色包 (Figure packages)

桌面宠物的「角色」是一个**只含数据**的包：一个 `figure.json` 加若干动画图片，不含任何代码。你可以用任何会做 GIF / 图片的工具做出自己的角色，打成 zip 发给别人。

内置角色 `cat`（像素橘猫）就在本目录 `public/figures/cat/`，它是只读的，可以当模板：应用里「🎨 编辑角色…」→ 复制一份，或直接对照它的 `figure.json`。（其中的 GIF 由 `npm run themes:gif` 从 `src/pet/sprites.json` 生成。）

## 怎么安装

- **收件文件夹**：把 `.zip` 丢进 `<数据文件夹>/figures/inbox/`（宠物右键 → 角色 → 📂 打开角色文件夹，里面有 `inbox`）。几秒内自动安装；成功后 zip 被删除，失败会改名为 `.zip.failed`，并在宠物上提示原因。
- **导入**：宠物右键 → 角色 → 📦 导入角色包…，或在 `#/figures` 页点「导入角色包…」。
- **直接放文件夹**：解压成 `<数据文件夹>/figures/<id>/`，手改 `figure.json` 保存即会热更新；写错时保留上一份有效配置并提示错误。
- **导出**：角色编辑页 → 导出，得到可分享的 zip。同 id 已存在时安装为 `<id>-2`；`cat` 这个 id 不能被覆盖。

## 包格式

zip 是**平铺**的：`figure.json` 和图片都在根目录，**不能有子文件夹**。

> macOS 访达（Finder）「压缩」出来的 zip 会带 `__MACOSX/` 文件夹，会被拒绝。请在终端用 `zip -r -X figure.zip figure.json *.gif`（先 `cd` 进角色文件夹、不要带文件夹本身），或用别的压缩工具，或直接用上面的收件文件夹 / 导出功能。

文件规则与上限：

- 只允许 `.json`（仅 `figure.json`）和 `.gif .png .webp .jpg`；图片内容按文件头检查，改了后缀的 exe 等会被拒绝。
- 文件名只能含英文字母、数字、`.`、`_`、`-`、空格（扩展名前最长 100 个字符），扩展名不区分大小写（`Walk.GIF` 可以）；不能有 `..`、绝对路径、目录。
- 单个文件 ≤ 20 MB，整个包 ≤ 150 MB，最多 300 个文件。
- 动画建议透明背景、正方形、边缘留白；GIF / APNG / 动图 WebP 会自动循环播放。

## figure.json

```json
{
  "schemaVersion": 1,
  "id": "my-dog",
  "name": "我的小狗",
  "version": "1.0.0",
  "author": "你的名字",
  "description": "一句话介绍",
  "pixelated": false,
  "size": 190,
  "texts": { "noun": "小狗", "feedMenu": "🍖 喂狗", "teaseMenu": "🦴 逗狗模式" },
  "actions": {
    "idle":  { "name": "闲置", "files": { "l": "idle.gif" }, "motion": "breathe" },
    "focus": { "name": "专注", "files": { "l": "focus.gif" }, "motion": "bob" },
    "party": { "name": "庆祝", "files": { "l": "party.gif" }, "motion": "cheer" },
    "walk":  { "name": "走路", "files": { "l": "walk-l.gif", "r": "walk-r.gif" }, "motion": "none" }
  },
  "slots": { "walk": ["walk"] },
  "behavior": {
    "idle": ["idle"],
    "focus": ["focus"],
    "paused": [],
    "break": [],
    "celebrate": { "actions": ["party"], "seconds": 6 },
    "random": [],
    "schedule": [{ "from": "22:00", "to": "07:00", "actions": ["idle"] }]
  },
  "foods": [
    {
      "id": "bone", "name": "骨头", "unit": "根", "emoji": "🦴", "servingsPerUnit": 1,
      "earnedBy": [{ "trigger": "pomodoro", "amount": 1 }],
      "eat": [], "eatSeconds": 5, "done": [],
      "toastEat": "啃啃啃~", "toastEmpty": "没有骨头啦",
      "icon": "bone.png"
    }
  ]
}
```

- `schemaVersion` 必须是 `1`。`id` 只能用小写字母、数字、`-`（3–40 个字符）。`size` 是默认显示大小，60–400（默认 190）。`pixelated: true` 让像素图放大后保持清晰。
- `texts`：`noun` 是角色的称呼（用于菜单和提示），`feedMenu` / `teaseMenu` 是右键菜单的两个入口文字。

### actions（动作）

`actions` 是 `动作id → 动作` 的表，动作 id 为 `A-Z a-z 0-9 _ -`（1–32 个字符）。每个动作：

- `name`：显示名；
- `files`：`l` = 朝左的动画，`r` = 朝右的动画（文件名）。只给一边时，另一边自动镜像；素材默认朝左；
- `motion`：叠加的 CSS 动效，`none` / `breathe` / `bob` / `cheer` / `hop`；
- `size`（可选）：这个动作单独的显示大小（60–400）。

动作本身只是素材，**什么时候播放**由下面的 slots、behavior、foods 引用它。引用了不存在的动作（或文件）会被自动清掉，角色仍能加载。

### slots（情境）

`slots` 把程序定义的**情境**映射到动作列表（多个动作会随机挑一个）。没填的情境会按回退链使用别的情境，或程序自带的 CSS 动效。情境 id 固定：

| 分组 | 情境 |
| --- | --- |
| 移动 | `walk` 走路 · `run` 奔跑（回退 walk）· `climb` 爬墙 / 倒挂（回退 walk） |
| 跳跃（三段连播） | `jumpstart` 起跳 · `jumpair` 空中 · `jumpland` 落地 |
| 停下来时 | `sit` 坐下发呆 · `fidget` 小动作（回退 sit）· `sleep` 睡觉 |
| 逗猫 | `teasewatch` 盯着玩具 · `teasecrouch` 准备扑 · `teasepaw` 坐着拨弄 · `pouncestart` / `pounceair` / `pounceland` 扑的三段 |
| 喂食 | `eatdone` 吃完满足（回退 sit） |
| 其他 | `drag` 被拎起来 |

完整列表与提示文字见 `electron/figure-slots.json`。

### behavior（什么时候显示什么）

每一项都是动作 id 列表（多个则随机挑一个）：

- `idle` 闲置、`focus` 番茄钟进行中、`paused` 暂停（空 = 同专注）、`break` 休息（空 = 同闲置）；
- `celebrate`：完成番茄钟时播放 `actions`，持续 `seconds` 秒（1–60）；
- `random`：只在闲置时，每隔 `minMinutes`–`maxMinutes` 分钟随机播放 `actions` `seconds` 秒；
- `schedule`：闲置时按时间段（`HH:mm`，可跨午夜）改用别的 `actions`。

### foods（食物与奖励）

每种食物：`id`、`name`、`unit`（单位）、`emoji`、`servingsPerUnit`（一个单位能喂几次）、`eat`（吃的时候播的动作）、`eatSeconds`（1–30）、`done`（吃完播的动作）、`toastEat` / `toastEmpty`（提示语）、`icon`（可选，包内图片）或 `builtinArt`（`treat` / `kibble`，用内置图案）。

`earnedBy` 决定什么时候获得食物，`trigger` 只有三种，`amount` 为 1–20：

| trigger | 时机 |
| --- | --- |
| `pomodoro` | 一次完整的番茄钟倒计时走完且工作记录已保存 |
| `task` | 完成一个任务 |
| `sprint` | 启动新 Sprint（上一轮有工作时长） |

同一次事件只发放一次，且只发给当前正在使用的角色；库存按角色分别保存。
