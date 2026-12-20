# 决策记录 / Decisions

> 记录"决定了什么、为什么"，以及试过但走不通的方案，免得下一个 agent 重复踩坑。
> 格式：`## YYYY-MM-DD 标题 (agent)`，下面写 决定 / 原因 / 被否决的方案。新的写在最上面。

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
