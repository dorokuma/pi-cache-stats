<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="assets/logo-light.svg">
  <img alt="pi-cache-stats logo" src="assets/logo-dark.svg" width="64" height="64">
</picture>

# pi-cache-stats

**在 Pi Agent 终端页脚实时盯住 Prompt 缓存命中率——并对比请求前缀快照，辅助排查是哪段系统提示词或工具定义发生了变化。**

[![Status: Superseded by Go](https://img.shields.io/badge/status-superseded%20by%20Go-8b5cf6?style=flat-square&labelColor=18181b)](https://github.com/dorokuma/pi-extensions/tree/main/go/cache-stats)
[![Pi Agent Extension](https://img.shields.io/badge/pi%20agent-extension-3b82f6?style=flat-square&labelColor=18181b)](https://github.com/dorokuma/pi-cache-stats)
[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square&labelColor=18181b)](./LICENSE)

[实际效果](#实际效果) · [核心特性](#核心特性) · [安装](#安装) · [命令](#命令) · [更多细节](#更多细节) · [许可证](#许可证)

[English](./README.md) · **简体中文**

</div>

> [!IMPORTANT]
> **本仓库的 TypeScript 扩展已由 [`pi-extensions/go/cache-stats`](https://github.com/dorokuma/pi-extensions/tree/main/go/cache-stats) 的 Go 实现接替，并停止 npm 发版。** 本仓仅作维护性保留与参考——新装请直接使用 Go 版本。此 TS 版本功能完整，仍保留了独有的 `▸ t/s` 最近一轮生成速率估算。

## 实际效果

一条钉在 Pi Agent 终端底部、实时刷新的状态栏：

```
◆ 87%  ◇ 95%  ▲ 42%  ▸ 45 t/s  ■ claude-sonnet-4
```

`◆` 累计命中率 · `◇` 上轮命中率 · `▲` 上下文占比 · `▸` 生成速率 · `■` 当前模型

## 核心特性

| | |
|---|---|
| **终端实时监控条** | 页脚常驻累计/上轮命中率、上下文占用分色预警与 `▸ t/s` 生成速率估算，全部实时刷新。 |
| **缓存前缀破坏者侦探** | 每次请求指纹化 `system` / `developer` / `instructions` / `tools` 四段及其顺序，兼容 OpenAI Chat/Responses 与 Anthropic 三种请求形状——观察命中率并比较请求前缀快照，辅助排查哪段变了。 |
| **严谨净输入口径** | 未观察到缓存交互或数据不可计算时显示 `n/a`；观察到缓存交互后，可测单轮未命中为 `0%`，绝不虚报好看数字。 |
| **零入侵 + 畸形负载熔断** | 纯只读观测：绝不改写 prompt 或 payload，遇 `Proxy` 对象、超限/畸形正文安全跳过。 |

## 安装

克隆仓库并执行安装脚本——它会把 `extensions/cache-stats.ts` 复制到你的 Pi 扩展目录：

```bash
git clone https://github.com/dorokuma/pi-cache-stats.git
cd pi-cache-stats
bash integrations/pi/install.sh
```

`install.sh` 幂等：部署副本与仓库源一致时报告 `unchanged`，不重写目标（mtime 不动）。失败显式而非静默——`md5sum` 缺失、`HOME` 未设置（仅在未指定非空 `PI_EXT_DEST` 时）、目标非绝对路径或为目录，均向 stderr 打印 `install.sh FAILED: ...` 并非零退出。可用 `PI_EXT_DEST=/abs/path/to/cache-stats.ts` 覆盖目标。pi 仅在会话启动时加载扩展——之后需 `/reload` 或新会话生效。

## 命令

```
/cache-stats          # 缓存统计（当前运行区间 + 全会话两个口径，含一行前缀状态）
/cache-stats prefix   # 最近一次前缀变化快照（只含类别/状态/长度）
/cache-stats disable  # 禁用本实例（不写统计、不装页脚、不更新前缀诊断）
/cache-stats enable   # 重新启用（仅 TUI 且 FOOTER 开启时恢复页脚）
/cache-stats reset    # 重置统计、未分类 400 列表、前缀比较状态与页脚实时视图
```

### 环境变量

| 变量 | 默认值 | 说明 |
| ------ | -------- | ------ |
| `PI_CACHE_STATS_VERBOSE` | `0` | 即使当轮无缓存交互也写入 custom turn 条目 |
| `PI_CACHE_STATS_FOOTER` | 启用 | TUI 下默认启用实时页脚；`0` / `false` 关闭 |
| `PI_CACHE_STATS_PREFIX_DIAGNOSTICS` | 启用 | 只读前缀变化快照；`0` / `false` / `off` / `no` 关闭 |

## 更多细节

<details>
<summary><strong>前缀诊断与净输入统计口径</strong></summary>

**净输入公式。** Pi 的 `usage.input` 在所有 API 下都是净输入，命中率为 `cacheRead / (input + cacheRead + cacheWrite)`，多轮聚合为 `sum(cacheRead) / sum(分母)`。`/cache-stats` 同时打印两个口径——`current run`（自 `session_start` 起，逐轮报告用它）与 `all session`（始终从会话开头扫描）。页脚 `◆` 用的是另一个窗口：按 `reset` 水位扫描，因此 reset 后的页脚数字只覆盖水位之后的条目，与命令的 `all session` 口径可能存在合理差异。无 `usage` 或分母为零的轮次显示 `n/a`，绝不伪造 `0%`。

**前缀快照。** 在本扩展的 `before_provider_request` hook 上，当前 payload 的快照会与同一实例、会话、provider、API、模型、endpoint 的上一份比较（endpoint 用完整 `baseUrl` 的带盐内存指纹隔离；指纹不打印，也不能证明真实后端路由）。只报告固定类别（`system` / `developer` / `instructions` / `tools`）、状态（`baseline` / `stable` / `changed` / `unknown` / `skipped` / `disabled`）以及长度或数量。工具数组按发送顺序比较；空区段与缺失、超限区段区分对待。

**作用域纪律。** 必要身份字段（ctx、model 的 provider/api/id、session id、baseUrl）必须是长度上限内的非空字符串，否则该次观察为 `skipped`，不写 scope 摘要，比较链（最多 8 条）清零。互斥字段混用（`messages` 与 `input`/`instructions` 同时存在）标 `unknown` 而非局部 `stable`。同一可比较 scope 下识别出的请求形状不同（`openai-chat` / `openai-responses` / `anthropic`）即 `changed`。

**它不是什么。** 这不是缓存失效结论、不是命中率或省 token 数字，也不是最终 HTTP body（后序扩展仍可改 payload）。字符数不是 token。若在已提取的 system 文本中识别出恰好一块形态完整的 `<project_instructions>` 或 `<available_skills>` 标签块，会额外给出长度摘要——用的是单调前进的线性扫描，不是回溯正则。

用 `PI_CACHE_STATS_PREFIX_DIAGNOSTICS=0` 关闭诊断。

</details>

<details>
<summary><strong>只读边界与畸形负载保护</strong></summary>

**构造上的只读。** 没有模块级 golden prompt，也不回滚 `systemPrompt`：每轮传入的 `systemPrompt` 原样保留，新工具、资源发现与其它扩展的改写都会到达模型。扩展绝不插入或覆盖 `prompt_cache_key`，不改 tools/messages/system 的 TTL，也绝不动 `PI_CACHE_RETENTION`。

**不可信输入处理。** payload 字段只按自有数据属性读取——不求值访问器，用 `util.types.isProxy` 跳过 `Proxy`（不跑陷阱），也不执行 `Symbol.iterator` / `toJSON`。诊断 `system` / `developer` 时不读历史 `user` / `assistant` / `tool` 正文。进入遍历、指纹或 scope 组成的字符串（含字段名）在昂贵处理前计入明确的长度/总量预算。宿主 `ctx` / `model` 调用抛错则该次观察 skipped，不泄漏异常文本。这是 JSON-like 数据的观测上限，不是任意 JS 的沙箱。

**优雅降级。** 只有 status/headers 的 400 记为 unknown，不改变缓存策略（扩展 API 不暴露响应正文）。未知或不安全 payload 原样放行；超限或缺失区段绝不标 `stable`。展示片段中来自 provider/model 的文本做有长度上限的控制字符净化，仅作用于展示。

**Pi 原生行为优先。** 未知端点尊重宿主/用户配置；本树不硬编码厂商能力表，离线测试通过不等于服务端已支持缓存或实测省钱。`compactionCacheLoss` 字段已移除——Pi 扩展 API 没有可靠的 compaction 事件来累计它。

</details>

<details>
<summary><strong>本地开发与 19 套离线测试</strong></summary>

开发规范见 [AGENTS.md](./AGENTS.md)（协作铁律、真实构建/测试命令）与 [.agents/notes/README.md](./.agents/notes/README.md)（决策笔记）。更多背景：[docs/testing-methodology.md](./docs/testing-methodology.md) 与 [docs/audit-remediation.md](./docs/audit-remediation.md)。

跑完整离线门禁：

```bash
make check
```

`make check` 先对扩展执行 `node --check`，再串行跑全部 19 个测试——加载被测扩展、驱动 Pi 事件、跑隔离的 AgentSession 工具集路径，并自检 comparison 辅助逻辑。不读取 `~/.pi/agent`、用户凭证，也不调用模型 API。

干净克隆不含 `node_modules`，需为 `make check` 指定宿主 SDK（包目录或其 `dist/` 均可）：

```bash
PI_CACHE_STATS_TEST_SDK=/path/to/@earendil-works/pi-coding-agent make check
```

`test/sdk-loader.mjs` 把裸导入映射到该 SDK，并自动解析同级 `@earendil-works/pi-tui`（可用 `PI_CACHE_STATS_TEST_TUI` 覆盖）。已验证兼容 SDK 0.84.2 / 0.85.1。

真实网络 A/B **必须显式选择**（不在 `make check` 中）：

```bash
PI_CACHE_STATS_BENCH=1 \
PI_CACHE_STATS_BENCH_PROVIDER=... \
PI_CACHE_STATS_BENCH_MODEL=... \
PI_CACHE_STATS_BENCH_AGENT_DIR=/explicit/isolated/agent-dir \
node test/comparison.mjs
```

</details>

## 参考

- OpenAI Prompt caching：前缀匹配、路由 key、保留期与成本
- Anthropic Prompt caching：缓存块、TTL、成本与顺序约束
- DeepSeek Context caching：自动前缀缓存（尽力而为）

## 许可证

[MIT](./LICENSE) — © 2025
