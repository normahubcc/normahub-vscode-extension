# Changelog

All notable changes to `normahub-ai-gateway` are documented in this file.

## [2.0.0] - 2026-12-05

### Added

- Native VS Code **Language Model Chat Provider (BYOK)** via
  `vscode.lm.registerLanguageModelChatProvider` (`VS Code 1.104+`), exposing
  NormaHub models directly inside VS Code Chat, Agent Mode, Tool Calling, and
  Inline Chat.
- Dynamic live catalog sync (`/api/v1/public/models`) with 15-minute TTL cache
  and automatic protocol routing (`POST /v1/messages` for `claude-opus-5-5`,
  `POST /v1/responses` for SSE streaming, and `/v1/chat/completions` with safe
  single fallback on `503 streaming_not_enabled`).
- Two-stage diagnostics checking both `/health` and authenticated `GET
  /v1/models` (`401`/`402`/`403`/`429`), plus `package.nls*.json` (EN + RU).
- Non-destructive `vscode.workspace.fs` setup wizard for **Continue**, **Claude
  Code**, **Codex CLI**, and **Aider**, plus accurate UI instructions for
  Cursor/Windsurf/Cline.

### Security

- Closed workspace-settings XSS/exfiltration chain: restricted `normahub.baseUrl`
  to `"scope": "application"`, added URL/protocol/metadata validation, moved
  webview JS/CSS into a dedicated bundle, enforced strict `nonce` CSP with zero
  `innerHTML` or raw template interpolation, and gated workspace writes behind
  `vscode.workspace.isTrusted`.
- Removed committed legacy `1.0.0.vsix`, `1.1.0.vsix`, `dist/extension.js`,
  `build_vsix.py`, and `llms*.txt`; switched packaging to `@vscode/vsce`.

### Fixed

- Replaced nonexistent `deepseek-v4.1-flash` default with live
  `deepseek-v4.1-flash-1017` and removed rigid 4-model setting enum.
- Replaced raw `https` calls with global `fetch` + `AbortController` + streaming
  `TextDecoder('utf-8')`, fixing VS Code proxy support, stuck timeouts, split
  Cyrillic chunks, cancellation, and multi-line WHATWG SSE framing.
- Separated `Clear Key` from `Save Key`, fixed Docs button to open
  `https://normahub.cc/docs`, added `deactivate()` cleanup, and preserved
  webview state across tab switches.

## [1.1.1] - 2026-12-05

- Security hardening fixes on legacy sidebar (superseded by `2.0.0` rebuild).

## [1.1.0] - 2026-10-12

- Initial Open VSX release.
