# 交接记录 / Handoff

> 每个 agent 开工前先读这里，收工前更新这里。只写"现在"的状态，过时内容直接改掉。
> 最后更新：2027-01-01（Claude，台历不再伸出屏幕）

## 当前状态
- 分支 `claude/desk-weather-form`：修复台历天气设置框（输入框被挤成 14px；画的拖动区域抢走全部点击，见 `desk.css` 的 `.page:has(.weather-edit)`）。lint / test（115/115）/ build 通过，真实 Electron 已验证；随 v1.4.4 发布。
- 分支 `claude/date-layout-spacing-f56b8d`：台历拖到屏幕边上会伸出去、右侧留白被切掉，现在启动和拖动后都会推回屏幕内（`electron/desk-geometry.cjs`）；自动定位的天气提示注明“按网络 IP 估计”。lint / test（115/115）/ build 通过，真实 Electron 已验证；随 v1.4.3 发布（版本号由 Daling 指定；1.5.1 曾合入 main 但已撤回，v1.5.0 保留，所以 1.4.3 比它新）。
- 分支 `claude/time-manager-video-outline-225fe2`：内置默认角色由黄猫 `cat` 换成小白猫 `xiaobai`（1.5.0）。专注时显示坐在桌前敲电脑的动画（`focus.gif`）。随 v1.5.0 发布。应用图标仍是旧黄猫（源图 `src/pet/sprites.json`）。
- 介绍视频（约 3 分钟）制作中：演示数据 `D:\elf-demo`（用 `ELF_USER_DATA_DIR` 启动），素材和 3 分钟无声粗剪在 `D:\elf-demo-video`（18 个镜头已录完，等 Daling 配旁白）。
- 分支 `claude/remove-vtime-component-ae5eea`：移除 vtime 清单页及 Outlook COM 读取（原因见 decisions.md）。版本升到 1.4.2，已提交并本地打包（该 worktree 的 frontend/release/）；未推送、未合并、未打 tag。
- 分支 `claude/window-snap-behavior-5eca85`：修复小猫吸附到被全屏软件挡住的窗口上。规则见 AGENTS.md「Free roam」，几何在 `electron/pet-visibility.cjs`。lint / test（120/120）/ build 通过，模拟和真实桌面快照已验证，Daling 试过开发版确认符合预期；版本升到 1.4.1，已本地打包（该 worktree 的 frontend/release/）并推送分支；未合并、未打 tag。
- 版本：`frontend/package.json` = **1.4.2**（本分支），已同步至 `origin/main` **`e2d7803`**（PR #20 骨骼动画原型 `frontend/scripts/rig-proto/`）。
- 已删除全部 9 项未追踪的旧桌宠主题 / 猫粮文件（`cat-food.cjs`、`pet-actions.json`、`pet-themes.cjs`、`public/themes/`、`catFood.ts`、`PetThemesPage.tsx`、`PixelCat.tsx`、`theme.ts`、`themes.json`），`lint` / `test`（107/107）/ `build` 全部通过。
- 剩余未提交：`AGENTS.md`（修改）、`CLAUDE.md`、`docs/memory/`，以及未被忽略的 `.claude/worktrees/`（9 个 worktree）。

## 目标 / 下一步
- [ ] 根据性能/内存审查结果按阶段落地优化（优先：移出打包冗余依赖 + 用 `net.fetch` 替换 AI SDK + 暂停后台高频轮询 + `tomatoStore`/`data-store` I/O 优化）。
- [ ] 提升性能、减小安装包体积（Daling 的明确目标）。
- [ ] 可选：将 `.claude/worktrees/` 加入 `.gitignore`，并清理过期构建产物（`release/win-unpacked*`、`dist/` 旧文件）。

## 未解决的问题
- （暂无）

## 会话日志（最近几条即可，旧的删掉）
- 2026-12-29 · Claude · 移除 vtime 清单（页面、导航、托盘菜单、Outlook COM 读取及其测试）；任务类型列表和日历的 Outlook 导入 / 订阅保留。
- 2026-12-27 · Claude · 分支 `claude/window-snap-behavior-5eca85`：小猫只吸附看得见的边缘（最大化 / 全屏窗口现在会遮挡后面的窗口）。
- 2026-12-27 · Claude · 分支 `claude/pet-menu-simplify`（1.4.0）：小猫右键菜单第一组只留「📋 管理任务」，删掉角色 / 大小 / 预览动作；管理窗口导航加「角色」「规划今天」「搜索」，角色页加「桌面大小」。托盘菜单未改。台历 PR #22 已合并。
- 2026-12-27 · Claude · 分支 `claude/desktop-calendar-widget-2523b8`：新增桌面台历（独立小窗，细节见 AGENTS.md「Desk calendar」）。事项默认收起，右上角有天气。lint / test（114/114）/ build 通过，开发版实跑截图检查过；版本升到 1.3.0，已提交到该分支并本地打包（frontend/release/），未推送、未合并、未打 tag。
- 2026-12-27 · Claude · 分支 `claude/ui-color-scheme-refresh-b88899`：像素主题改为清新浅色并换成易读字体，修掉写死的 `white` 底色（规划窗口黄字看不清的原因）。另按 Daling 要求新增深色主题 `nightelf`（暗夜精灵：血月、蝙蝠、枯树林、眨眼）。lint / test（107/107）/ build 通过，已提交到该分支，未推送、未合并。
- 2026-12-20 · Antigravity · 拉取远端 `origin/main`（`2c0f586..e2d7803`），删除 9 项无引用的未追踪旧桌宠主题/猫粮文件，`frontend` 的 `lint` / `test`（107/107）/ `build` 全部通过。
- 2026-12-20 · Antigravity · 完成全项目（Electron / 前端 / 后端 / 体积）内存与性能只读 Code Review：发现 `openai`+`@anthropic-ai/sdk`（~39.25 MB）与前端打包依赖重复（~12.23 MB）可立减 ~51.5 MB；`dist/assets/` 残留 ~810 KB 旧构建；`pet-roam` / `win-tracker` / `keepPetOnTop` 持续后台高频轮询；`data-store.saveHistory()` 全量重写历史日文件；`tomatoStore` 每秒同步写 `localStorage` 且 `pause()` 不停定时器；后端 Prisma 缺二级索引、统计全表聚合、无分页与事务/归属校验。
- 2026-12-20 · Claude · 建立 `docs/memory/`，在 AGENTS.md 加入跨 agent 记忆规则，新增 `CLAUDE.md`（只导入 AGENTS.md）。
