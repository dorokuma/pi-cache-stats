<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="assets/logo-light.svg">
  <img alt="pi-cache-stats logo" src="assets/logo-dark.svg" width="64" height="64">
</picture>

# pi-cache-stats

**See your LLM prompt-cache hit rate live in the Pi Agent terminal footer — and compare request-prefix snapshots to help spot which system prompt or tool changed.**

[![Status: Superseded by Go](https://img.shields.io/badge/status-superseded%20by%20Go-8b5cf6?style=flat-square&labelColor=18181b)](https://github.com/dorokuma/pi-extensions/tree/main/go/cache-stats)
[![Pi Agent Extension](https://img.shields.io/badge/pi%20agent-extension-3b82f6?style=flat-square&labelColor=18181b)](https://github.com/dorokuma/pi-cache-stats)
[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square&labelColor=18181b)](./LICENSE)

[What it looks like](#what-it-looks-like) · [Highlights](#highlights) · [Install](#install) · [Commands](#commands) · [More Details](#more-details) · [License](#license)

**English** · [简体中文](./README.zh-CN.md)

</div>

> [!IMPORTANT]
> **This repository's TypeScript extension has been superseded by the Go implementation at [`pi-extensions/go/cache-stats`](https://github.com/dorokuma/pi-extensions/tree/main/go/cache-stats) and is no longer published to npm.** It is kept for maintenance and reference only — for new installs, use the Go version. This TS version is still fully functional and keeps its unique `▸ t/s` last-turn generation-speed estimate.

## What it looks like

A live status bar pinned to the bottom of your Pi Agent terminal, refreshed in real time:

```
◆ 87%  ◇ 95%  ▲ 42%  ▸ 45 t/s  ■ claude-sonnet-4
```

`◆` cumulative hit rate · `◇` last-round hit rate · `▲` context occupancy · `▸` generation speed · `■` current model

## Highlights

| | |
|---|---|
| **Live footer monitor** | Cumulative + last-round hit rate, color-coded context-usage warnings, and a `▸ t/s` generation-speed estimate — all at the bottom of your terminal. |
| **Prefix-buster detective** | Fingerprints the `system` / `developer` / `instructions` / `tools` sections and their order on every request, for OpenAI Chat/Responses and Anthropic shapes — so you can inspect hit rates and compare request-prefix snapshots to help spot which section changed. |
| **Honest net-input accounting** | `n/a` is shown only when no cache interaction was observed or the value is not computable; once cache interaction is observed, a measurable missed round shows as `0%` — it never flatters you with fabricated numbers. |
| **Zero-intrusion + payload guards** | Purely read-only observation: never rewrites the prompt or the payload, and safely skips `Proxy` objects and oversize/malformed bodies. |

## Install

Clone the repository and run the install script — it copies `extensions/cache-stats.ts` into your Pi extension directory:

```bash
git clone https://github.com/dorokuma/pi-cache-stats.git
cd pi-cache-stats
bash integrations/pi/install.sh
```

`install.sh` is idempotent: when the deployed copy already matches the repo source it reports `unchanged` and leaves the file (and its mtime) alone. It fails loudly instead of silently — a missing `md5sum`, an unset `HOME` (only when no non-empty `PI_EXT_DEST` is given), or a non-absolute / directory destination all print `install.sh FAILED: ...` to stderr and exit non-zero. Override the destination with `PI_EXT_DEST=/abs/path/to/cache-stats.ts`. Pi loads extensions at session start — run `/reload` or start a new session afterwards.

## Commands

```
/cache-stats          # Cache statistics (current run + all-session scopes, incl. a prefix-status line)
/cache-stats prefix   # Latest prefix-change snapshot (categories / status / lengths only)
/cache-stats disable  # Disable this instance (no stats, no footer, no prefix updates)
/cache-stats enable   # Re-enable (footer only if TUI and FOOTER is on)
/cache-stats reset    # Reset stats, unclassified 400s, prefix state, and the footer live view
```

### Environment variables

| Variable | Default | Description |
| ---------- | --------- | ------------- |
| `PI_CACHE_STATS_VERBOSE` | `0` | Persist custom turn entries even on zero-cache turns |
| `PI_CACHE_STATS_FOOTER` | enabled | Live footer on by default in TUI; `0` / `false` disables it |
| `PI_CACHE_STATS_PREFIX_DIAGNOSTICS` | enabled | Read-only prefix-change snapshots; `0` / `false` / `off` / `no` disables it |

## More Details

<details>
<summary><strong>How Prefix Diagnostics &amp; Net-Input Formula Work</strong></summary>

**Net-input formula.** Pi's `usage.input` is net input tokens across all APIs, so the hit rate is `cacheRead / (input + cacheRead + cacheWrite)`, aggregated multi-turn as `sum(cacheRead) / sum(denominator)`. `/cache-stats` prints two scopes — `current run` (since `session_start`, used by per-turn reports) and `all session` (always scanned from the start of the session). The footer's `◆` uses a different window: it scans from the `reset` watermark, so post-reset footer numbers cover only entries since the reset and can legitimately differ from the command's `all session` scope. Rounds with no `usage` or a zero denominator show `n/a`, never a fabricated `0%`.

**Prefix snapshots.** At this extension's `before_provider_request` hook, a snapshot of the current payload is compared with the previous snapshot for the same instance + session + provider + API + model + endpoint (endpoints are isolated by a salted in-memory fingerprint of the full `baseUrl`; the fingerprint is never printed and is not evidence of real routing). Only fixed categories (`system` / `developer` / `instructions` / `tools`), a status (`baseline` / `stable` / `changed` / `unknown` / `skipped` / `disabled`), and lengths or counts are reported. Tool-array order is compared as sent; empty sections are distinct from missing or oversize ones.

**Scope discipline.** Required identity fields (ctx, model provider/api/id, session id, baseUrl) must be non-empty strings within length caps, otherwise the observation is `skipped`, no scope summary is stored, and the comparison chain (max 8) is cleared. Mixed exclusive fields (`messages` together with `input`/`instructions`) are `unknown` rather than a partial `stable`. Different recognized shapes (`openai-chat` / `openai-responses` / `anthropic`) inside a comparable scope are `changed`.

**What it is not.** This is not a cache-invalidation verdict, not a hit-rate or token-savings number, and not the final HTTP body (later extensions can still change the payload). Character counts are not tokens. If exactly one well-formed `<project_instructions>` or `<available_skills>` block is recognized inside extracted system text, an extra length summary is shown — via a linear forward scan, not a backtracking regex.

Turn diagnostics off with `PI_CACHE_STATS_PREFIX_DIAGNOSTICS=0`.

</details>

<details>
<summary><strong>Defensive Boundaries (Read-Only &amp; Malformed Payload Guards)</strong></summary>

**Read-only by construction.** There is no module-global golden prompt and no `systemPrompt` rollback: every turn's incoming `systemPrompt` is kept unchanged, and new tools, resource discovery, and edits from other extensions all remain visible to the model. The extension never inserts or overwrites `prompt_cache_key`, never rewrites tools/messages/system TTL, and never touches `PI_CACHE_RETENTION`.

**Untrusted input handling.** Payload fields are read only as own data properties — accessors are not evaluated, `Proxy` objects are skipped via `util.types.isProxy` without running traps, and `Symbol.iterator` / `toJSON` are never invoked. History `user` / `assistant` / `tool` bodies are not read when diagnosing `system` / `developer`. Strings entering walking, fingerprinting, or scope formation (including field names) are charged against explicit length and total-character budgets before expensive work. Host `ctx` / `model` calls that throw skip the observation without leaking the exception text. These are JSON-like observation limits, not a sandbox against arbitrary JavaScript.

**Graceful degradation.** A 400 with only status/headers is recorded as unknown without changing cache strategy (the extension API does not expose the response body). Unknown or unsafe payloads are passed through unchanged; oversize or missing sections are never labeled `stable`. Display fragments that embed provider/model text are control-character-sanitized and length-bounded for display only.

**Pi-native behavior first.** Unknown endpoints keep host/user configuration; this tree hard-codes no vendor capability table, and offline tests are not evidence of server-side caching or bill savings. The `compactionCacheLoss` field was removed — the Pi extension API has no reliable compaction event to accumulate it.

</details>

<details>
<summary><strong>Development &amp; Offline Regression Tests</strong></summary>

Development conventions live in [AGENTS.md](./AGENTS.md) (collaboration rules, real build/test commands) and [.agents/notes/README.md](./.agents/notes/README.md) (decision notes). Additional background: [docs/testing-methodology.md](./docs/testing-methodology.md) and [docs/audit-remediation.md](./docs/audit-remediation.md).

Run the full offline gate:

```bash
make check
```

`make check` runs `node --check` on the extension, then all 19 test suites serially — loading the extension, driving Pi events, running an isolated AgentSession tool-set path, and self-checking comparison helpers. It does not read `~/.pi/agent`, user credentials, or call a model API.

A clean clone carries no `node_modules`, so point `make check` at a host SDK (the package directory or its `dist/`):

```bash
PI_CACHE_STATS_TEST_SDK=/path/to/@earendil-works/pi-coding-agent make check
```

`test/sdk-loader.mjs` maps bare imports onto that SDK and auto-resolves its sibling `@earendil-works/pi-tui` (override with `PI_CACHE_STATS_TEST_TUI`). Verified SDK compatibility: 0.84.2 / 0.85.1.

A real network A/B is **opt-in only** (never part of `make check`):

```bash
PI_CACHE_STATS_BENCH=1 \
PI_CACHE_STATS_BENCH_PROVIDER=... \
PI_CACHE_STATS_BENCH_MODEL=... \
PI_CACHE_STATS_BENCH_AGENT_DIR=/explicit/isolated/agent-dir \
node test/comparison.mjs
```

</details>

## References

- OpenAI Prompt caching: prefix matching, routing keys, retention, and cost
- Anthropic Prompt caching: cache blocks, TTL, cost, and order constraints
- DeepSeek Context caching: automatic prefix caching (best-effort)

## License

[MIT](./LICENSE) — © 2025
