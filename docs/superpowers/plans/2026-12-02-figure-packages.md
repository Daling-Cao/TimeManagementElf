# 角色包（Figure Packages）第 1 步 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the pet theme system with self-contained, data-only figure packages (actions, slot mapping, behavior, foods with per-figure inventory, texts) that install from zip, export to zip, and are edited on a config-driven settings page.

**Architecture:** Main process owns figure storage under `<dataRoot>/figures/` (`electron/figures.cjs`), zip install/export (`figure-package.cjs`), sanitising (`figure-schema.cjs`), migration (`figure-migrate.cjs`) and per-figure food (`figure-food.cjs`). The pet renderer resolves engine slots → figure actions through pure functions in `src/pet/figure.ts`. The settings page `#/figures` renders from `figure.json` + `electron/figure-slots.json`.

**Tech Stack:** Electron 43 (CJS main), React 19 + TS 5.9, Vite; `fflate` (new dependency) for zip; tests with Node 24's built-in `node --test` (TS files run via native type stripping; no new test framework).

**Spec:** `docs/superpowers/specs/2026-12-02-figure-packages-design.md`

**Repo note:** `D:\dev\Private\TimeManagementElf-1.2.0` is not a git repository. Before Task 1 run `git init && git add -A && git commit -m "baseline before figure packages"` (ask the user first). If the user declines, skip every "Commit" step.

## Global Constraints

- Packages are data only: entries limited to `.json .gif .png .webp .jpg`; images checked by magic bytes; no subdirectories, no `..`, no absolute names.
- Limits: single file ≤ 20 MB, total ≤ 150 MB, ≤ 300 files; figure `size` 60–400 (default 190).
- `schemaVersion` = 1. Figure id `^[a-z0-9-]{3,40}$`; action id `^[A-Za-z0-9_-]{1,32}$`.
- Storage: `<dataRoot>/figures/<id>/`, inbox `<dataRoot>/figures/inbox/`, backups `<dataRoot>/figures/.backup/<id>/`, inventory `<dataRoot>/figures/figure-food.json`. `figureId` and `figuresMigrated` in `userData/app-settings.json`.
- Built-in figure `cat` lives in `frontend/public/figures/cat/`, read-only, id cannot be overwritten (import of same id → `cat-2`).
- Protocol `elf-figure://figures/<id>/<file>` replaces `elf-theme://`.
- Reward triggers: exactly `pomodoro`, `task`, `sprint`. Keys `session:<id>`, `task:<id>`, `sprint:<taskId>:<startedAt>`. Grant only to the active figure; record key only when something was granted.
- Main-window inline styles use `--tm-*` variables only; routes stay on `HashRouter` with `#/...` links.
- Old user data is never deleted: `userData/pet-themes` → renamed `pet-themes.migrated`; `cat-food.json` kept.
- `npm run lint`, `npm run build`, `npm test` (frontend) must pass.

## Review Focus

1. **The user's real "小白猫" theme** (only `-l` files for jump/sit/sleep, 3 custom states, base `pixel-gif`) must migrate with every file and appear identical → fixture test in Task 5.
2. **A hand-edited `figure.json` that is invalid JSON or references missing files** → keep the last valid config and report an error; never crash → test in Task 3.
3. **Hostile or broken zips** (path traversal, nested dir, a `.gif` that is really a `.exe`, oversize, missing `figure.json`, unsupported `schemaVersion`) → rejected, nothing written outside the temp dir → tests in Task 2.
4. **Deleting an action still referenced** by slots / behavior / foods → references removed by the cleaner, figure still loads → test in Task 1.
5. **Active figure removed, or data folder switched to one without it** → falls back to `cat`; inbox watcher follows the new root → tests in Task 3.

---

### Task 1: Slot registry, schema cleaner, test harness

**Files:**
- Create: `frontend/electron/figure-slots.json`, `frontend/electron/figure-schema.cjs`
- Create: `frontend/electron/__tests__/figure-schema.test.cjs`
- Modify: `frontend/package.json` (script `"test": "node --test electron/__tests__/"`; Task 8 appends `tests/`)

**Interfaces:**
- Produces: `figure-slots.json` = `{ groups: [{id,name}], slots: [{ id, group, name, hint, fallback: string[], awake: boolean }] }` with slot ids exactly: `walk run climb jumpstart jumpair jumpland sit fidget sleep teasewatch teasecrouch teasepaw pouncestart pounceair pounceland eatdone drag`. Fallbacks: `run→[walk]`, `climb→[walk]`, `fidget→[sit]`, `teasecrouch→[pouncestart,teasewatch]`, `teasepaw→[teasewatch,sit]`, `teasewatch→[sit]`, `eatdone→[sit]`; `awake:false` only for `sleep`. Hints copied from the old `pet-actions.json` (`lick`/`stretch` hints merged into `fidget`).
- Produces: `figure-schema.cjs` exports `SCHEMA_VERSION = 1`, `TRIGGERS = ['pomodoro','task','sprint']`, `MOTIONS = ['none','breathe','bob','cheer','hop']`, `cleanFigure(raw: object, opts: { files?: Set<string> }): Figure` (throws `Error` with a Chinese message when `schemaVersion` unsupported or `id` invalid).
- `Figure` shape = spec §6.2 exactly (`behavior.*` arrays of action ids; `celebrate: {actions, seconds}`; `random[]: {actions,minMinutes,maxMinutes,seconds}`; `schedule[]: {from,to,actions}`; `foods[]: {id,name,unit,icon?,emoji,servingsPerUnit,earnedBy:[{trigger,amount}],eat,eatSeconds,done,toastEat,toastEmpty,builtinArt?:'treat'|'kibble'}`).

- [ ] **Step 1: Write failing tests** in `figure-schema.test.cjs` (`node:test` + `node:assert/strict`):
  - `drops references to missing actions`: actions `{a}`; `slots.walk=['a','zz']`, `behavior.idle=['zz']`, food `eat=['zz']` → `slots.walk` is `['a']`, `behavior.idle` is `[]`, food `eat` is `[]`.
  - `drops action files not present when opts.files given`: `files:{l:'x.gif'}` with `opts.files=new Set()` → action kept, `files` is `{}`.
  - `clamps numbers`: `size: 9999` → `400`; `size:'x'` → `190`; food `servingsPerUnit: 0` → `1`; `eatSeconds: 999` → `30`.
  - `rejects bad id and schema`: `id:'../x'` throws; `schemaVersion: 2` throws.
  - `drops unknown trigger and slot`: `earnedBy:[{trigger:'lottery',amount:1}]` → `[]`; `slots.fly` removed.
- [ ] **Step 2:** `cd frontend && npm test` → FAIL (module missing).
- [ ] **Step 3:** Implement `figure-schema.cjs` and `figure-slots.json`. Reuse `clampNumber/cleanText/TIME_RE` from `pet-themes.cjs` (copy; that file is deleted in Task 11). Limits: ≤ 200 actions, ≤ 20 foods, ≤ 10 rules per list, `amount` 1–20, `eatSeconds` 1–30, `celebrate.seconds`/`random.seconds` 1–60.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(figures): slot registry and figure.json cleaner`.

### Task 2: Zip validation, install and export

**Files:**
- Create: `frontend/electron/figure-package.cjs`, `frontend/electron/__tests__/figure-package.test.cjs`
- Modify: `frontend/package.json` (dependency `fflate`)

**Interfaces:**
- Consumes: `cleanFigure`, `SCHEMA_VERSION` (Task 1).
- Produces:
  - `readPackage(zip: Uint8Array): { figure: Figure, files: Map<string, Uint8Array> }` — throws `Error` (Chinese message) on any violation of Global Constraints.
  - `writeFigureDir(root: string, pkg, opts: { reservedIds: Set<string> }): { id: string, dir: string }` — writes to `<root>/.tmp-<rand>/`, then: if `<root>/<id>` exists move it to `<root>/.backup/<id>/` (replacing older backup), rename temp → `<root>/<id>`. If `id` is in `reservedIds` uses `<id>-2` (then `-3` …) and rewrites `figure.id`.
  - `exportFigure(dir: string): Uint8Array` — zips `figure.json` + every file it references (not `.local-edits`).
  - `isImage(buf: Uint8Array, ext: string): boolean` (GIF/PNG/WebP/JPG magic bytes).

- [ ] **Step 1: Write failing tests** (build zips in-test with `fflate.zipSync`; temp roots via `fs.mkdtempSync(os.tmpdir())`):
  - `installs a valid package` → `<root>/demo/figure.json` and `walk.gif` exist; returned id `demo`.
  - `rejects path traversal` (`'../evil.gif'`), `rejects nested entry` (`'a/b.gif'`), `rejects fake gif` (`'x.gif'` = `MZ…` bytes), `rejects missing figure.json`, `rejects schemaVersion 2`, `rejects 301 files` → each throws; `fs.readdirSync(root)` has no `demo` and no `.tmp-*` left.
  - `backs up previous version`: install v1 then v2 → `.backup/demo/figure.json` has version `1.0.0`, live one `2.0.0`.
  - `reserved id gets suffix`: `reservedIds={'cat'}`, package id `cat` → id `cat-2`, `figure.json` id `cat-2`.
  - `export round-trips`: `readPackage(exportFigure(dir))` deep-equals the installed figure and file set.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** `npm install fflate` and implement. Size checks use the zip directory's uncompressed sizes before inflating (`fflate.unzipSync` with `filter`).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(figures): zip package install/export`.

### Task 3: Figure store, inbox and file watching

**Files:**
- Create: `frontend/electron/figures.cjs`, `frontend/electron/__tests__/figures.test.cjs`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces (module `figures.cjs`; all paths injectable for tests):
  - `registerScheme(protocol)`; `init({ builtinDir: string, root: string, protocol?, net?, onChange?: (evt:{type:'changed'|'installed'|'error', id?, message?}) => void })`
  - `setRoot(root: string)` — re-point, reload, restart watchers (called after data folder change).
  - `list(): FigureInfo[]` where `FigureInfo = { id, name, version, builtin: boolean, figure: Figure, baseUrl: string }` (`baseUrl` = `./figures/<id>/` for built-in, `elf-figure://figures/<id>/` otherwise); built-ins first.
  - `get(id): FigureInfo | null`; `resolveId(id): string` (returns `id` if installed else `'cat'`).
  - `create({ copyFrom: string, name: string }): FigureInfo` (new id `my-<base36>`), `update(id, patch: Partial<Figure>): FigureInfo`, `setActionFile(id, actionId, side: 'l'|'r', data: Uint8Array, ext): FigureInfo`, `clearActionFile(id, actionId, side)`, `setFoodIcon(id, foodId, data, ext)`, `remove(id)`, `installZip(buf: Uint8Array, opts?: { onlyIfNewer?: boolean }): FigureInfo | null`, `exportZip(id): Uint8Array`, `processInbox(): Promise<void>`, `folder(id?): string`.
  - Every `update/set*/clear*` writes `.local-edits`. `installZip` over a dir with `.local-edits` first copies it to `<id>-mine` (name + `（我的修改）`). `onlyIfNewer` compares semver; equal or lower → returns `null`.
  - Built-in figures reject `update/set*/clear*/remove` with `Error('内置角色是只读的，请先复制一份')`.
  - Watches `<root>/figures/inbox` (debounce 500 ms) and each user `figure.json` (debounce 300 ms). On invalid external edit: keep previous in-memory figure, emit `{type:'error', id, message}`.

- [ ] **Step 1: Write failing tests:**
  - `lists builtin first and resolves missing to cat`.
  - `edits are blocked on builtin`.
  - `update writes .local-edits; reinstall keeps a -mine copy` → `list()` contains `demo` and `demo-mine` named `Demo（我的修改）`.
  - `onlyIfNewer skips same version` → returns `null`.
  - `processInbox installs zip, deletes it; bad zip renamed .zip.failed`.
  - `invalid external figure.json keeps last valid` → write `{` to file, call internal `reload(id)` → `get(id).figure.name` unchanged, `onChange` got `type:'error'`.
  - `setRoot switches figures and inbox` → after `setRoot(root2)`, `processInbox()` reads `root2/figures/inbox`.
  - `remove active falls back` → `resolveId('demo')` after `remove('demo')` is `'cat'`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement. Protocol handler mirrors `pet-themes.cjs` `init` (validate id + filename regex `^[A-Za-z0-9_.-]{1,80}\.(gif|png|webp|jpg)$`).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(figures): figure store with inbox and watchers`.

### Task 4: Built-in cat package

**Files:**
- Create: `frontend/public/figures/cat/figure.json`; copy `frontend/public/themes/pixel-gif/{idle,focus,celebrate,play}.gif` into `public/figures/cat/`
- Modify: `frontend/scripts/build-gif-theme.mjs` (output dir → `public/figures/cat/`)
- Test: `frontend/electron/__tests__/figure-cat.test.cjs`

**Interfaces:**
- Produces: figure `cat` — `name '像素橘猫'`, `version '1.0.0'`, `pixelated true`, `size 190`, `texts.noun '小猫'`, `feedMenu '🍖 喂猫'`, `teaseMenu '🦋 逗猫模式'`; actions `idle/focus/celebrate/play` with motions `breathe/bob/cheer/hop`; `slots` all empty (CSS fallbacks reproduce today's look); behavior = today's `DEFAULT_BEHAVIOR` as arrays; foods:
  - `treat` 猫条 / 根 / 🐟 / `builtinArt:'treat'` / `servingsPerUnit 1` / `earnedBy [{pomodoro,1}]` / `toastEat '吧唧吧唧~ 好吃! 🐟'` / `toastEmpty '没有猫条啦，写完番茄钟工作记录就有 🐟'`
  - `kibble` 猫粮 / 包 / 🥣 / `builtinArt:'kibble'` / `servingsPerUnit 2` / `earnedBy [{task,1}]` / `toastEat '嘎吱嘎吱~ 🥣'` / `toastEmpty '没有猫粮啦，完成一个任务就有 🥣'`

- [ ] **Step 1:** Test `cat figure is already clean`: `cleanFigure(json, {files: <dir listing>})` deep-equals `json`.
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** add files. **Step 4:** PASS. **Step 5: Commit** `feat(figures): built-in cat package`.

### Task 5: Migration of old custom themes

**Files:**
- Create: `frontend/electron/figure-migrate.cjs`, `frontend/electron/__tests__/figure-migrate.test.cjs`, fixture `frontend/electron/__tests__/fixtures/pet-themes/custom-abcd1234/` (copy of the 小白猫 `theme.json` structure with 1-byte valid GIF files)

**Interfaces:**
- Consumes: `cleanFigure`, cat package.
- Produces: `migrateThemes({ oldRoot, figuresRoot, catDir }): { migrated: string[] }` — per `custom-*`: standard states → actions of same id (missing upload → copy cat GIF); `customStates` → actions (keep name); `act-<x>-<l|r>` → action `<x>` with that side, slot `<x>` (`lick`/`stretch` → `fidget`, both kept as separate actions); `sizes/motions` → per action; `behavior` → arrays; foods/texts copied from cat; `version '1.0.0'`. Renames `oldRoot` → `oldRoot + '.migrated'`. Idempotent (no-op when `oldRoot` missing).
- Produces: `legacyThemeToFigureId(themeId: string): string` (`pixel`/`pixel-gif`/'' → `cat`, `custom-*` → same).

- [ ] **Step 1: Failing tests:** `migrates 小白猫-shaped theme` → all 18 files present in `figures/custom-abcd1234/`; `slots.jumpstart` = `['jumpstart']`; action `jumpstart.files` = `{l: …}` only; action `s-3qgw24kxq.name` = `坐着`; `behavior.idle` = `['idle']`; old dir renamed `.migrated`. `second run is a no-op`. `legacyThemeToFigureId` cases.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS. **Step 5: Commit** `feat(figures): migrate old custom themes`.

### Task 6: Per-figure food inventory and rewards

**Files:**
- Create: `frontend/electron/figure-food.cjs`, `frontend/electron/__tests__/figure-food.test.cjs`

**Interfaces:**
- Produces:
  - `init(file: string)`; `setFile(file)` (data folder change)
  - `award(trigger: 'pomodoro'|'task'|'sprint', key: string, fig: Figure): { granted: { foodId, units }[], inventory: Inventory }` — dedupe on `${trigger}:${key}`, recorded only if `granted.length > 0`; max 3000 keys.
  - `consume(fig: Figure, foodId: string): boolean` — uses one serving (`units` opened as `servingsPerUnit` servings).
  - `snapshot(fig: Figure): Inventory` where `Inventory = { figureId, foods: [{ id, name, unit, emoji, units, servings, fed, earned }] }`
  - `importLegacy(catFoodJson: object, figureId: string)` — `treats`→`treat.units`, `servings`→`kibble.servings`, counters, and old `awarded` keys (`treat:session:x` → `pomodoro:session:x`, `kibble:task:x` → `task:task:x`). Runs once (`legacyImported: true` in the file).
- [ ] **Step 1: Failing tests:** `awards only matching foods of active figure`; `no matching food → not recorded` (award with figure lacking `sprint`, then figure with sprint food, same key → granted); `same key twice → second not granted`; `consume uses servings across units` (kibble 1 unit = 2 servings → two consumes true, third false); `inventory kept per figure`; `importLegacy maps counts and keys`.
- [ ] **Step 2:** FAIL. **Step 3:** implement (file format per spec §6.5). **Step 4:** PASS. **Step 5: Commit** `feat(figures): per-figure food inventory`.

### Task 7: Main process wiring, bridge, menus

**Files:**
- Modify: `frontend/electron/main.cjs`, `frontend/electron/preload.cjs`, `frontend/src/pet/petAPI.d.ts`
- Create: `frontend/src/pet/figure.ts` containing **types only** for now (`Figure`, `FigureInfo`, `Inventory`, `RewardTrigger`, `Motion`); Task 8 adds functions.
- Keep the old `petThemesAPI` / `awardFood` / `reportThemes` declarations in `petAPI.d.ts` as optional, marked `/** @deprecated removed in Task 11 */`, so the renderer still compiles until Tasks 8–10 stop using them. The pet page is expected to be broken at runtime between Task 7 and Task 8.

**Interfaces:**
- Consumes: Tasks 3, 5, 6.
- Produces bridge `window.figuresAPI`: `list(): Promise<FigureInfo[]>`, `getSelected(): Promise<string>`, `select(id)`, `create(input)`, `update(id, patch)`, `setActionFile(id, actionId, side, data: Uint8Array, ext)`, `clearActionFile(id, actionId, side)`, `setFoodIcon(id, foodId, data, ext)`, `remove(id)`, `importZip(): Promise<FigureInfo|null>` (main shows open dialog), `exportZip(id): Promise<string|null>` (save dialog, returns path), `openFolder(id?)`, `preview(actionOrSlot: string)`, `getInventory(): Promise<Inventory>`, `onChanged(cb)`, `onSelectedChanged(cb)`.
- `petAPI` changes: `awardFood(kind,key)` → `award(trigger, key)`; `getFood()` → returns `Inventory`; `reportThemes` → `reportLegacyTheme(themeId: string)` (sent once by the pet page on start with `localStorage['pet-theme']`). Pet state messages: `{type:'figure', info: FigureInfo}`, `{type:'figures-changed'}`, `{type:'feed', foodId, inventory}`, `{type:'reward', granted, inventory}`.
- IPC names: `figures:list|selected|create|update|set-action-file|clear-action-file|set-food-icon|remove|import|export|inventory` (invoke), `figures:select|preview|open-folder` (send), `food:award` (send, `(trigger, key)`).
- Startup order in `app.whenReady`: `dataStore.init` → `figures.init({builtinDir: <dist or public>/figures, root: dataRoot})` → if `!settings.figuresMigrated`: `migrateThemes`, set `figuresMigrated: 1` and `pendingLegacyInventory: true` → `figureFood.init(<dataRoot>/figures/figure-food.json)`. On `pet:legacy-theme` (or 30 s timeout) while `pendingLegacyInventory`: `figureId = legacyThemeToFigureId(...)`, `importLegacy(cat-food.json)`, clear flag. On data root change: `figures.setRoot`, `figureFood.setFile`.
- Menus (copy exact): submenu `角色` (radio per figure, then `📦 导入角色包…`, `📂 打开角色文件夹`, `🎨 编辑角色…` → `openPage('/figures')`); feed submenu label `texts.feedMenu`, items `` `${emoji} 喂${name}（剩 ${servings} 次）` ``, then disabled lines `` `${triggerLabel} → ${name} ×${amount}` `` with `triggerLabel` = `番茄钟倒计时走完并写下工作记录` / `完成一个任务` / `结束一个 Sprint`; hide item `` `🙈 隐藏${noun}` `` / `` `🐱 显示${noun}` ``; tease item `texts.teaseMenu`; `预览动作` lists figure actions then slots. Same in tray. Toasts on install: `` `已安装角色 ${name} ${version}` ``; on error the error message.
- [ ] **Step 1:** Implement; remove `pet-themes.cjs`, `cat-food.cjs`, `pet-actions.json` requires.
- [ ] **Step 2:** `npm run build && npm run lint` → both pass.
- [ ] **Step 3:** Copy a zip built from the Task 2 test helper into `<dataRoot>/figures/inbox/` while `npm run electron:build` runs → figure appears in the `角色` menu and the zip is removed; the install toast and pet visuals are checked in Task 8 (the pet renderer is still old here). Check the log for errors from `figures` / `figure-food`.
- [ ] **Step 4: Commit** `feat(figures): main process, bridge and menus`.

### Task 8: Pet renderer resolves slots to figure actions

**Files:**
- Create: `frontend/src/pet/figure.ts`, `frontend/tests/figure.test.ts`
- Modify: `frontend/src/pet/DesktopPet.tsx`, `frontend/src/pet/PetView.tsx`, `frontend/src/pet/pet.css` (food icon overlay), `frontend/electron/pet-roam.cjs` (`pickFidget` returns `sit|fidget|sleep`: old `lick`+`stretch` probabilities merged into `fidget`)
- Create: `frontend/src/pet/scale.ts` (move `loadPetScale` / `savePetScale` / `DEFAULT_PET_SCALE` unchanged from `theme.ts`; `localStorage['pet-scale']` keeps working)
- Delete: `frontend/src/pet/PixelCat.tsx` (`theme.ts` / `themes.json` are deleted in Task 10, because `PetThemesPage` and `PetBehaviorEditor` still import them)
- Modify: `frontend/package.json` test script → `node --test electron/__tests__/ tests/`

**Interfaces:**
- Consumes: `FigureInfo`, `Figure` types (declared in `src/pet/figure.ts`, re-used by `petAPI.d.ts`), `figure-slots.json` passed in as data.
- Produces (pure, no JSON/DOM imports so `node --test` can run them):
  - `pickAction(fig: Figure, ids: string[], rand?: () => number): string | null` — random among ids that exist and have a file.
  - `resolveSlot(fig, slot: string, registry: SlotRegistry, rand?): string | null` — slot list, then `fallback` chain.
  - `actionSource(info: FigureInfo, actionId: string, facingRight: boolean): { url: string, mirrored: boolean } | null`
  - `ambientAction(fig, ctx: { focus, paused, onBreak, now: Date }, rand?): string` — behavior lists incl. `schedule`; defaults to first action when a list is empty.
  - `awakeFallback(fig, registry, rand?)` — first hit of `sit`, `fidget`, `teasewatch`, else `null` (caller then uses `play` + CSS like today).
  - `actionSize(fig, id): number`, `maxFigureSize(fig): number`, `actionMotion(fig, id): Motion`.
  - `actionRefs(fig, actionId, registry): string[]` — human-readable places referencing the action, format `情境：<slot name>`, `行为：闲置|专注|暂停|休息|庆祝|随机|时间段`, `食物：<food name> · 吃|吃完` (used by Task 10's delete warning).
- `DesktopPet.tsx` keeps its current decision tree but calls `resolveSlot` for each situation and `food.eat`/`food.done` for eating; `showFood` becomes the food object (render `builtinArt` SVGs, else `icon` `<img>`, else `emoji`). Broken image → fall back to `cat` idle GIF.
- [ ] **Step 1: Failing tests** (`tests/figure.test.ts`, `import … from '../src/pet/figure.ts'`): `resolveSlot uses fallback run→walk`; `resolveSlot returns null when chain empty`; `pickAction skips actions without files`; `actionSource mirrors single side`; `ambientAction uses schedule 22:00–07:00 at 23:30` and `wraps midnight at 06:59`; `awakeFallback never returns sleep`; `actionRefs lists slot/behavior/food uses` → for an action used in `slots.walk`, `behavior.idle` and food 披萨 `eat`: `['情境：走路', '行为：闲置', '食物：披萨 · 吃']`.
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** implement and switch the renderer. **Step 4:** `npm test && npm run build && npm run lint` → pass.
- [ ] **Step 5:** `npm run electron:build`: built-in cat looks as before (idle breathes, focus bobs, walking waddles); switch to migrated 小白猫 → walk/run/climb/jump/sit/sleep GIFs play; feed 猫条 shows the 🐟 bowl.
- [ ] **Step 6: Commit** `feat(figures): pet renders figure actions`.

### Task 9: Reward call sites

**Files:**
- Create: `frontend/src/core/figureRewards.ts` (replaces `src/core/catFood.ts`, delete it)
- Modify: `SimpleTomatoPage.tsx:150,200`, `SimpleTasksPage.tsx:393`, `CalendarPage.tsx:198`, `src/components/SprintPanel.tsx:48`

**Interfaces:**
- Produces: `awardReward(trigger: RewardTrigger, key: string): void`, `rewardForSession(sessionId)`, `rewardForTask(taskId)`, `rewardForSprint(taskId: string, startedAt: string | null, sprintMinutes: number)` (no-op when `sprintMinutes <= 0`; key uses `startedAt ?? 'start'`).
- [ ] **Step 1:** Replace calls (`awardTreatForSession` → `rewardForSession`, `awardKibbleForTask` → `rewardForTask`); in `startNewSprint` call `rewardForSprint(task.id, task.sprintStartedAt, currentSprintStats(task).totalMinutes)` before patching (use the stats field name that `computeTaskTimeStats` actually returns).
- [ ] **Step 2:** `npm run build && npm run lint` pass. In the app: finish a 1-min pomodoro → cat gets 🐟 toast; complete a task → kibble.
- [ ] **Step 3: Commit** `feat(figures): rewards by trigger`.

### Task 10: Config-driven settings page `#/figures`

**Files:**
- Create: `frontend/src/pages/FiguresPage.tsx` (+ `src/components/figures/{ActionsEditor,SlotsEditor,FoodsEditor,FigureInfoEditor}.tsx`)
- Modify: `frontend/src/components/PetBehaviorEditor.tsx` (state ids → multi-select action ids), `frontend/src/App.tsx` (route `/figures`, `/pet-themes` → `<Navigate to="/figures" replace />`)
- Delete: `frontend/src/pages/PetThemesPage.tsx`

**Interfaces:**
- Consumes: `window.figuresAPI` (Task 7), `figure-slots.json`, `actionRefs` (Task 8).
- Delete also: `frontend/src/pet/theme.ts`, `frontend/src/pet/themes.json` (move anything still needed into `figure.ts` / `scale.ts`).
- Sections in order: 基本信息 / 动作 / 情境 / 行为 / 食物 / 文字 / 导出·打开文件夹·删除. Built-in figure: all inputs disabled, banner `内置角色是只读的` + button `复制一份来改`. Deleting an action shows `dialogAPI.confirm` listing `actionRefs`. Uploads read the file as `Uint8Array` and send ext from the file name. Food editor shows current inventory from `getInventory()` for the selected figure if it is active.
- [ ] **Step 1:** Build the page; every change goes through `figuresAPI.update` / `set*`; reload on `onChanged`.
- [ ] **Step 2:** `npm run build && npm run lint` pass.
- [ ] **Step 3:** In the app: copy `cat` → add action `吃披萨` with a GIF, add food 披萨 (`pomodoro ×1`, eat = 吃披萨), export → zip; delete the figure; drop the zip in the inbox → reinstalled identically; feed 披萨 plays the GIF.
- [ ] **Step 4: Commit** `feat(figures): config-driven figure editor`.

### Task 11: Cleanup, docs, CI

**Files:**
- Delete: `frontend/electron/pet-themes.cjs`, `frontend/electron/pet-actions.json`, `frontend/electron/cat-food.cjs`, `frontend/public/themes/` (after `public/figures/cat` exists; update `public/themes/README.md` content into `public/figures/README.md` describing the package format)
- Modify: `AGENTS.md` (replace "Swappable themes" + "Action library" + "Feeding" paragraphs with figure-package description: paths, IPC, triggers, inbox), `.github/workflows/ci.yml` (frontend job: add `npm test` after lint)
- [ ] **Step 1:** `grep -rn "pet-themes\|petThemesAPI\|cat-food\|pet-actions\|elf-theme\|theme.ts\|PixelCat" frontend/src frontend/electron` → no hits.
- [ ] **Step 2:** `npm test && npm run lint && npm run build` → all pass.
- [ ] **Step 3: Commit** `chore(figures): remove theme system, update docs and CI`.
