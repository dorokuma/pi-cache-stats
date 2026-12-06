# Agent 协作指南

档位：L1

## 状态与生效边界
- 已被 `pi-extensions/go/cache-stats` 接替并停止 npm 发版（不发新版本，历史 Tag/Release 只读保留）。
- 源码为 `extensions/cache-stats.ts`，验证入口 `make check`（无 `node_modules` 须设 `PI_CACHE_STATS_TEST_SDK`）。
- 改动后须运行 `bash integrations/pi/install.sh` 同步至 `~/.pi/agent/extensions/cache-stats.ts` 并 `/reload` 或重启 Pi 才生效。Pi 0.84.2 会将 `.ts.bak-*` 当扩展加载，严禁在扩展或部署目录保留 `.bak`。

## SDK 与运行时不可约边界
- 仅验证过 SDK `0.84.2 / 0.85.1`。状态按扩展 factory 实例隔离，并发 `AgentSession` 禁共用承载同一扩展实例的 `resourceLoader`。
- `after_provider_response` 仅暴露 status/headers，无 body/usage（400 不改缓存策略）。
- `agent-loop` 结束流时不发 `message_update(done)` 且先执行工具再发 `turn_end`，必须由 `message_end` 补打流结束戳。
- `sessionManager.getEntries()` 每次返回新浅拷贝数组，禁引用 `===` 脏检查（须用条目计数水位标）。

## 只读与语义底线
- 严格只读：不改写 `systemPrompt`、TTL、`prompt_cache_key` 或 `PI_CACHE_RETENTION`。
- `before_provider_request` 前缀快照仅观测本节点输入，非最终 HTTP body；`chars ≠ tokens`。
- 命中率公式 `cacheRead / (input + cacheRead + cacheWrite)`（不含 output）；不可测或全无缓存交互时显示 `n/a`，不伪造 `0%` 或未配置价格的费用。
