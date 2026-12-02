# 角色包（Figure Packages）设计 · 第 1 步

日期：2026-12-02 · 状态：草稿，待确认

## 1. 意图

现在的桌面宠物只有"一只猫换皮"：动作清单（`electron/pet-actions.json`）是全局固定的，喂食写死为猫条 / 猫粮（`electron/cat-food.cjs`），菜单文字里到处是"猫"。用户想要的是**角色（figure）**：每个角色是一个独立的包，自带动画、动作清单、食物和文字。切换角色时这些全部一起切换。比如猫吃猫条、扑玩具；蜘蛛侠吃披萨、吃意面，每种吃法都有自己的动画。

角色包是一个 zip：`figure.json`（配置）加上所有动画文件。放进指定文件夹就会自动安装；也可以从应用里导出，分享出去。以后（第 3 步）会从自己的服务器或 GitHub 仓库自动同步角色包，所以**包的格式必须自包含、只有数据**。

## 2. 目标 / 非目标 / 反目标

**目标（第 1 步）**
- 定义角色包格式：`figure.json` 加动画文件，zip 打包，带 `schemaVersion`。
- 角色只有一种形式。现在的橘猫变成内置角色包；已有的自定义主题（包括"小白猫"）自动迁移成角色包，一个文件都不丢。
- 动作数量不限、由角色自己定义。引擎的各种"情境"（走、跳、休息、逗猫、吃…）在配置里映射到角色的动作上，一个情境可以挂多个动作，随机挑一个播放。
- 食物由角色自己定义，数量不限。每种食物有图标、"吃"的动作、获得方式（奖励时机写在配置里）。**每个角色有单独的库存。**
- 设置页按配置动态生成：动作、食物、情境映射、行为规则、文字都能在应用里改，改完写回 `figure.json`。
- 导入（选文件 / 放进收件文件夹自动安装）和导出 zip。
- 菜单、提示里的"猫""猫条""猫粮"等文字来自角色配置。

**非目标（后续步骤）**
- 新的运动方式"摆荡 / 吐丝"（第 2 步）。
- 远程同步：服务器 / GitHub 地址、索引文件、自动更新（第 3 步）。第 1 步只需保证格式和安装流程能直接被它复用（安装入口是"给一个 zip → 校验 → 装好"）。

**反目标（即使能用也算失败）**
- 角色包里能带可执行代码（JS、HTML、脚本）。包只能是 JSON 和图片。
- 用户现有的"小白猫"等自定义主题、已有的猫条 / 猫粮库存在升级后丢失。
- 一个坏包（格式错、文件缺失、zip 路径穿越）导致应用崩溃，或者把文件写到角色目录以外。
- 番茄钟、任务、日历等主功能因为角色系统出错而受影响。奖励发放失败只记日志。

## 3. 约束

- 只能用 Electron 主进程读写文件；渲染进程通过 preload 桥接访问。
- 路由保持 `HashRouter`，页面走 `#/...`（AGENTS.md）。
- 主窗口内联样式只用 `--tm-*` 变量。
- 前端 `npm run lint` 和 `npm run build` 必须通过（CI）。
- 漫游引擎（`pet-roam.cjs`）的运动逻辑本步骤不改，只改"它发出的情境名 → 播哪个动画"这一层。

## 4. 做法（已选 A）

| | 做法 | 取舍 |
|---|---|---|
| **A（已选）** | 角色包取代主题系统：只有"角色"一个概念；内置猫做成只读的内置包；旧自定义主题迁移；固定动作清单、写死的食物、`PetThemesPage` 都换成配置驱动 | 改动面大（引擎映射层、喂食、菜单、设置页都要动）。换来的是只有一种东西，打包、同步、分享都围绕它 |
| B | 主题保留，外面包一层"角色"引用主题，再加动作和食物 | 前期改得少，但会有两套并存的东西（主题动作槽 vs 角色动作），"动作数量不限"在固定槽上做不干净，打包同步要带两种东西 |
| C | 包里可带脚本，自己控制运动 | 最灵活。但会从网上自动下载并执行代码，而本程序能读 Outlook 和任务，风险不可接受；还要设计脚本 API。用户选了"只放数据" |

用户选择 A，并且先做第 1 步。

## 5. 用户已经定下的内容

- 一个角色 = 一个包（配置 + 全部动画），和角色绑定的动作、动画、食物都在包里。
- 包只放数据；新的运动方式靠更新程序加入（"摆荡"在第 2 步）。
- 吃不同的食物是不同的动作（吃披萨 ≠ 吃意面）。
- 设置页按配置动态生成，在应用里改的内容存回配置；也能直接改配置文件；能导出。
- 一切都可以"挂多个或挂单个"，非常灵活。
- **每个角色单独一份库存；奖励时机写在配置里。**
- 安装方式：放进某个地方自动解压安装。以后从服务器或 GitHub 地址自动下载（第 3 步）。

## 6. 设计

### 6.1 概念

- **动作（action）**：角色的一个动画，带名字、朝左 / 朝右两个文件（至少一个；只有一个时镜像使用）、可选显示大小、可选附加 CSS 动效。现在的"状态"（idle / focus / 自定义状态）和"动作槽"（`act-walk-l`…）**合并成同一种东西**：都只是动作。
- **情境（slot）**：引擎在某一刻处于的情况，由程序定义、随程序版本增加，角色包不能新增。角色在 `slots` 里把每个情境映射到一个或多个动作。
- **行为（behavior）**：闲置 / 专注 / 暂停 / 休息 / 庆祝 / 随机 / 按时间段，沿用现在 `PetBehavior` 的结构，只是引用的从"状态 id"改为"动作 id"。每一项都可以填多个动作，随机挑一个。
- **食物（food）**：角色自己定义，带获得方式、份量和吃的动作。
- **文字（texts）**：角色称呼、菜单和提示里的词。

### 6.2 `figure.json`（schemaVersion 1）

```jsonc
{
  "schemaVersion": 1,
  "id": "spiderman-demo",            // [a-z0-9-]{3,40}，包的身份；同 id = 同一个角色
  "name": "蜘蛛侠",
  "version": "1.0.0",                // semver，导入同 id 时用来判断新旧
  "author": "", "description": "",
  "pixelated": false,                 // 是否按像素风渲染
  "size": 190,                        // 默认显示大小 60–400
  "texts": {
    "noun": "蜘蛛侠",                  // 菜单 / 提示里的称呼：「🙈 隐藏蜘蛛侠」
    "feedMenu": "🍕 喂蜘蛛侠",          // 可选，缺省 "🍖 喂{noun}"
    "teaseMenu": "🕸️ 逗蜘蛛侠"         // 可选，缺省 "🦋 逗{noun}模式"
  },
  "actions": {
    "idle":   { "name": "发呆",  "files": { "l": "idle.gif" } },
    "swingL": { "name": "向左荡", "files": { "l": "swing-l.gif", "r": "swing-r.gif" }, "size": 220, "motion": "none" },
    "eatPizza": { "name": "吃披萨", "files": { "r": "eat-pizza.gif" } }
    // 动作 id：[A-Za-z0-9_-]{1,32}；files 的值是包内文件名
  },
  "slots": {
    "walk": ["walk"], "run": ["run"], "climb": ["climb"],
    "jumpstart": [...], "jumpair": [...], "jumpland": [...],
    "sit": ["sit", "sit2"], "fidget": ["lick", "stretch"], "sleep": ["sleep"],
    "teasewatch": [...], "teasecrouch": [...], "teasepaw": [...],
    "pouncestart": [...], "pounceair": [...], "pounceland": [...],
    "eatdone": [...], "drag": [...]
  },
  "behavior": {
    "idle": ["idle"], "focus": ["focus"], "paused": [], "break": [],
    "celebrate": { "actions": ["celebrate"], "seconds": 6 },
    "random": [{ "actions": ["play"], "minMinutes": 30, "maxMinutes": 45, "seconds": 6 }],
    "schedule": [{ "from": "22:00", "to": "07:00", "actions": ["sleep"] }]
  },
  "foods": [
    {
      "id": "pizza", "name": "披萨", "unit": "块",
      "icon": "pizza.png",                         // 可选，库存 / 吃东西时显示；没有就用 emoji
      "emoji": "🍕",
      "servingsPerUnit": 1,                        // 得到 1 份能吃几次
      "earnedBy": [{ "trigger": "pomodoro", "amount": 1 }],
      "eat": ["eatPizza"], "eatSeconds": 5,        // 吃的时候播的动作（随机挑一个）
      "done": ["happy"],                           // 吃完播放；空 = 用 slots.eatdone
      "toastEat": "好吃！🍕", "toastEmpty": "没有披萨啦，完成一个番茄钟就有"
    }
  ]
}
```

所有字段都由主进程清洗（沿用 `pet-themes.cjs` `cleanMeta` 的思路）：引用了不存在的动作就删掉，数值夹到合法范围，未知字段丢弃。

### 6.3 情境列表与回退

情境列表放在程序里的 `electron/figure-slots.json`（取代 `pet-actions.json`），每项有 `id / group / name / hint / fallback`。设置页按这个文件分组显示，提示文字也来自这里。

回退规则保持现在 `DesktopPet.tsx` 的效果，改为由数据驱动：
- 情境没有映射时，按 `fallback` 链往下找（例如 `run → walk`、`climb → walk`、`fidget → sit`、`teasecrouch → pouncestart → teasewatch`）。
- 都找不到时，用当前行为里的闲置动作加上现有的 CSS 动效（`waddle / run / leap / hop / munch / wiggle / paw`）凑出效果，和今天没上传素材时一样。
- "醒着"的情境不能回退到睡觉的闲置动作，保持现在的 `awake()` 逻辑：回退到 `sit / fidget / teasewatch` 映射的动作。

引擎（`pet-roam.cjs`）现在发出的休息小动作是 `sit / lick / stretch / sleep`。第 1 步改为发出 `sit / fidget / sleep`（原来的 `lick` 和 `stretch` 都归为 `fidget`，概率合并），其他情境名不变。

### 6.4 吃东西

- 喂食由 `(角色, 食物 id)` 决定：库存减 1 份，渲染进程播放 `food.eat` 里随机挑的一个动作，持续 `eatSeconds`；然后播放 `food.done`（为空时用 `slots.eatdone`）。
- `eat` 为空时，回退到"醒着"的动作，再叠加食物图标（`icon`，没有就用 `emoji`）和 `munch` 动效，相当于今天的猫条小碗效果。现有的 `TreatArt / KibbleArt` 矢量图只保留给内置猫的"猫条 / 猫粮"使用（内置包的食物 `icon` 留空，用一个内部标记 `"builtinArt": "treat" | "kibble"`）。

### 6.5 奖励与库存

- 奖励时机是程序定义的固定列表，配置里只能从中选：
  - `pomodoro`：一次完整番茄倒计时走完并写入工作记录（今天的猫条时机）
  - `task`：完成一个任务（今天的猫粮时机）
  - `sprint`：在 `SprintPanel` 里点「启动新 Sprint」，结束了一个累计时间大于 0 的 Sprint
- 一次事件（key：`session:<id>` / `task:<id>` / `sprint:<taskId>:<startedAt>`）**只发给当时正在使用的角色**，发放该角色所有 `earnedBy` 匹配这个时机的食物。去重全局只发一次：同一个任务反复勾选完成，换角色也不会再发。
- 库存文件：`<数据文件夹>/figures/figure-food.json`
  `{ awarded: [keys…], figures: { <figureId>: { <foodId>: { units, servings, earned, fed } } } }`
  删除角色时保留它的库存记录（重新安装同 id 的包时库存还在）。
- 迁移：旧的 `cat-food.json` 里的猫条 / 猫粮数量和已发放 key，迁到**迁移时正在使用的角色**名下的 `treat` / `kibble` 两种食物。已迁移的自定义主题和内置猫都带这两种食物。

### 6.6 存放位置与内置包

- 内置角色：随程序发布在 `frontend/public/figures/<id>/`（`figure.json` 加 GIF），只读。第 1 步只有一个内置角色 **`cat`（像素橘猫）**，素材用现有 `public/themes/pixel-gif/`，加上 `sprites.json` 现有的 4 个状态。
- 用户角色：`<数据文件夹>/figures/<id>/`。
- 渲染进程通过自定义协议 `elf-figure://figures/<id>/<file>` 读取（取代 `elf-theme://`），内置包通过相对路径读取。
- 当前选中的角色存在 `app-settings.json` 的 `figureId` 字段：主进程需要它来发奖励、生成菜单，所以不再放在渲染进程的 `localStorage`。

### 6.7 安装、导入、导出

- **统一入口** `installZip(buffer, source)`：第 3 步的同步也会调用它。
  1. 用 `fflate` 解压到内存（我的决定：纯 JS、体积小、不需要原生模块）。
  2. 校验：必须有 `figure.json` 且 `schemaVersion` 受支持；只允许 `.json .gif .png .webp .jpg`，按 magic bytes 检查图片；条目名不能含 `..`、绝对路径或子目录（包内是扁平结构）；单文件 ≤ 20 MB，总大小 ≤ 150 MB，文件数 ≤ 300。
  3. 清洗 `figure.json`。
  4. 写入临时目录，然后原子替换 `<数据文件夹>/figures/<id>/`。原来的版本先移到 `<数据文件夹>/figures/.backup/<id>/`（每个 id 只保留最近一份）。
  5. 通知页面刷新，并弹一个提示：「已安装角色 xxx 1.0.0」。
- **同 id 已存在时**：直接替换，库存保留（我的决定：包就是用来更新的，旧版本有备份可以找回）。内置角色的 id 不能被覆盖，导入同 id 的包时会自动改名为 `<id>-2`。
- **收件文件夹**：`<数据文件夹>/figures/inbox/`。启动时扫描一次，运行中用 `fs.watch` 监听；发现 `.zip` 就安装，成功后删除 zip，失败则改名为 `.zip.failed` 并记日志、提示。宠物菜单里有「📂 打开角色文件夹」。
- **导入**：宠物菜单「角色 → 📦 导入角色包…」打开文件选择框，选中后走同一个入口。
- **导出**：设置页「导出」把角色目录打成 zip，用保存对话框保存为 `<id>-<version>.zip`。内置角色也能导出，可以作为制作新角色的模板。
- **直接改配置文件**：设置页有「打开文件夹」按钮。主进程监听已安装角色的 `figure.json`，外部改动保存后自动重新清洗、加载；改错时提示错误，继续使用上一份有效配置。

### 6.8 迁移（首次启动新版本时，只执行一次）

- `userData/pet-themes/custom-*/` 每个主题转换成一个角色（id 沿用，比如 `custom-mwm2wbhv3mcu`）：
  - 4 个标准状态 → 同名动作；没有上传文件的状态，复制内置 `cat` 的对应 GIF。
  - `customStates` → 动作（名字保留）。
  - `act-<x>-l/r` → 动作 `<x>`，加上对应的情境映射；其中 `lick` 和 `stretch` 映射到 `fidget`。
  - `sizes / motions / behavior` 换成动作 id 照搬。
  - 食物：带上内置猫的 `treat` / `kibble`。
  - `texts.noun = "小猫"`。
- 迁移完成后把旧目录改名为 `pet-themes.migrated`（不删除），在 `app-settings.json` 写入 `figuresMigrated: 1`。
- 旧选择 `localStorage['pet-theme']` 是 `pixel` 或 `pixel-gif` 时选 `cat`，是 `custom-*` 时选同 id 的角色。这个值在渲染进程，所以由宠物页启动时上报一次给主进程，主进程写入 `figureId`。

### 6.9 菜单与文字

- 宠物菜单里的「主题」子菜单改为「角色」：已安装角色的单选列表，后面是 `📦 导入角色包…`、`📂 打开角色文件夹`、`🎨 编辑角色…`。
- 「🍖 喂猫」改为 `texts.feedMenu`，子项根据当前角色的食物动态生成，例如「🍕 喂披萨（剩 3 块）」，获得方式的说明由 `earnedBy` 生成。
- 「🙈 隐藏小猫」改为「🙈 隐藏{noun}」，「🦋 逗猫模式」改为 `texts.teaseMenu`，鼠标悬停时显示库存。
- 「预览动作」子菜单列出当前角色的所有动作，加上情境列表。
- 托盘菜单同步修改。

### 6.10 设置页 `#/figures`

取代 `#/pet-themes`（旧地址重定向过来），**整个页面由 `figure.json` 和 `figure-slots.json` 生成**：
- 左侧：角色列表（内置的标"只读"，有「复制一份来改」按钮）、导入、新建（从内置猫复制）。
- 右侧分区：
  - **基本信息**：名字、版本、作者、称呼、大小、像素风。
  - **动作**：列表，可以添加、重命名、删除；每个动作上传 / 替换左右文件，设置大小、CSS 动效，并预览。删除时提示哪些地方在引用它。
  - **情境**：按 `figure-slots.json` 分组，每个情境用多选框挑选动作，显示回退提示。
  - **行为**：沿用 `PetBehaviorEditor`，改为多选动作。
  - **食物**：添加、删除；名字、单位、emoji / 图标、份量、获得方式（时机 + 数量，可以多条）、吃的动作、吃完的动作、提示文字；显示当前库存。
  - **文字**。
  - **导出 / 打开文件夹 / 删除角色**。
- 每次改动通过 IPC 交给主进程清洗后写回 `figure.json`。主进程向宠物窗口发送 `{ type: 'figures-changed' }`，宠物重新加载。

### 6.11 要替换或删除的现有代码

- 删除：`electron/pet-themes.cjs`、`electron/pet-actions.json`、`electron/cat-food.cjs`、`src/pet/themes.json`、`src/pages/PetThemesPage.tsx`、`src/pet/PixelCat.tsx`（画布渲染器；内置猫改用 GIF，坏素材回退到内置 `cat` 的 idle GIF）。
  - `sprites.json`、`scripts/preview-sprites.mjs` 和 `themes:gif` 保留，用来生成内置猫的 GIF。
- 新增：`electron/figures.cjs`（存储、清洗、协议、安装、导出、迁移、监听）、`electron/figure-food.cjs`、`electron/figure-slots.json`、`src/pet/figure.ts`（取代 `theme.ts` 的解析逻辑）、`src/pages/FiguresPage.tsx`，以及桥接 `window.figuresAPI`。
- 修改：`main.cjs`（菜单、IPC、奖励）、`preload.cjs`、`petAPI.d.ts`、`DesktopPet.tsx` / `PetView.tsx`（按情境挑动作）、`pet-roam.cjs`（`lick`/`stretch` → `fidget`）、`src/core/catFood.ts`（改为按时机上报）、`SprintPanel` 加入 `sprint` 时机、`App.tsx` 路由。
- `AGENTS.md` 里宠物相关的段落同步更新。

## 7. 留给实现者决定的

- 设置页的具体布局和视觉（遵守 `--tm-*` 规范）。
- 情境的分组和提示措辞，以及每个情境回退链的细节（以保持今天的观感为准）。
- `fs.watch` 的去抖、临时目录的位置和命名。
- 测试怎么写：清洗、zip 校验和迁移是纯函数，优先给它们写测试。

## 8. 构建者检查后补充的决定（我的决定，用户可以改）

1. **版本与本地修改**：在应用里编辑一个角色时，主进程在角色目录里写一个 `.local-edits` 标记文件，不改动 `version`。
   - 安装同 id 的包时，如果已安装的那份带这个标记，先把它另存为一个新角色 `<id>-mine`（名字加上「（我的修改）」），再安装新包。用户的修改永远不会被覆盖。
   - 版本规则：手动导入（选文件或收件文件夹）总是安装，不论版本高低；`installZip` 带一个参数 `{ onlyIfNewer }`，第 3 步同步时传 `true`，只有版本更高才安装。
2. **当前角色没有对应时机的食物**：不发放，也不记录这个 key。key 只在真正发放后才记录（按 key 全局去重）。这样不会因为当时用的角色没有某种食物而永久占掉这次奖励。
3. **内置猫的样子**：内置 `cat` 使用现有的 `pixel-gif` GIF。这 4 个 GIF 本来就是从同一份 `sprites.json` 生成的。四个动作分别带上今天的 CSS 动效 `breathe / bob / cheer / hop`，并按像素风（`image-rendering: pixelated`）渲染，观感基本不变，不需要补画新的 GIF。
4. **旧库存的迁移时机**：角色文件迁移在主进程启动时完成；旧库存先标记为 `pendingInventory`，等宠物页上报 `localStorage['pet-theme']` 后，再归到对应的角色。如果宠物页 30 秒内没有上报（比如异常），就归到 `cat`。
5. **缩放**：`localStorage['pet-scale']` 保持不变，仍是叠加在角色 `size / sizes` 上的个人显示偏好，不写进角色包。迁移后大小和现在一致。

6. **位置（用户决定：全放在一起）**：角色、收件文件夹、备份和库存都放在用户选的数据文件夹（`data-store.cjs` 的 `dataRoot`）下的 `figures/` 里，和任务数据放在一起。
   - 更换数据文件夹时，现有的 `copyMissingTree` 会把 `figures/` 一起复制过去。`figures.cjs` 和 `figure-food.cjs` 在数据文件夹更换后重新指向新位置，重新加载并重启收件文件夹的监听。
   - 当前选中的角色 `figureId` 和 `figuresMigrated` 仍放在 `userData/app-settings.json`，因为它们是这台电脑的偏好。如果新位置里没有这个角色，就回退到 `cat`。
   - 迁移的来源仍是 `userData/pet-themes/`，迁移目标是数据文件夹。
