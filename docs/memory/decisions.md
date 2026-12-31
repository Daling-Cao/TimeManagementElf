# 决策记录 / Decisions

> 记录"决定了什么、为什么"，以及试过但走不通的方案，免得下一个 agent 重复踩坑。
> 格式：`## YYYY-MM-DD 标题 (agent)`，下面写 决定 / 原因 / 被否决的方案。新的写在最上面。

## 2026-12-31 内置角色换成小白猫 (Claude)
- **决定**：删除内置黄猫 `cat`，`xiaobai` 成为唯一的内置角色和回退角色；旧 `cat` 名下的食物自动转给它。
- **原因**：Daling 觉得黄猫不像猫、不好看；小白猫有完整的走 / 跑 / 跳动作。

## 2026-12-29 移除 vtime 清单 (Claude)
- **决定**：删掉 `#/vtime` 页和只为它服务的 Outlook COM 读取。任务类型默认列表不变；`SETTINGS_KEYS` 仍含 `vtimeMeetingOverrides`，因为 settings.json 是整份覆盖写入，去掉会抹掉旧规则。
- **原因**：Daling 现在不需要 vtime。以后要恢复，从 `037eab4` 取回相关文件。

## 2026-12-27 像素主题改为浅色 (Claude)
- **决定**：`pixel` 主题用浅薄荷底 + 深色字，只保留直角/块状阴影和计时器的像素数字，正文与标题用系统字体。
- **原因**：Daling 反馈深色像素风看不清。内联样式里底色一律用 `var(--tm-surface)`，不要写 `white`。

## 2026-12-20 跨 agent 共享记忆用纯文件 (Claude)
- **决定**：`AGENTS.md` 是唯一的规则来源；`CLAUDE.md` 只写 `@AGENTS.md`；动态的项目记忆放在 `docs/memory/`（`handoff.md` + 本文件）。
- **原因**：Claude Code、Codex、Antigravity 都能读 AGENTS.md 和普通文件，不依赖任何额外服务；文件随 Git 走，也能在 Obsidian 里看。
- **以后可选**：如需自动记忆 / 语义搜索，再加一个所有 agent 共用的 MCP 记忆服务（如 Basic Memory、Memorix）。

<!-- 模板
## YYYY-MM-DD 标题 (agent)
- **决定**：
- **原因**：
- **否决的方案**：
-->

## 2026-12-27 小猫只吸附看得见的边缘（Claude）
“能不能趴”和“能不能挡住别人”分开判断：最大化 / 铺满屏幕的窗口不当表面，但仍参与遮挡。之前在枚举阶段直接丢掉它们，导致猫趴到看不见的窗口上。屏幕四边始终算可见。
