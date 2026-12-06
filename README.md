<picture>
  <source
    media="(prefers-color-scheme: dark)"
    srcset="https://raw.githubusercontent.com/normahubcc/normahub-vscode-extension/main/docs/assets/hero-dark.png"
  >
  <source
    media="(prefers-color-scheme: light)"
    srcset="https://raw.githubusercontent.com/normahubcc/normahub-vscode-extension/main/docs/assets/hero-light.png"
  >
  <img
    alt="Norma AI Gateway — VS Code, Cursor & Windsurf"
    src="https://raw.githubusercontent.com/normahubcc/normahub-vscode-extension/main/docs/assets/hero-light.png"
  >
</picture>

[![License: MIT](https://img.shields.io/badge/license-MIT-16a34a.svg?style=flat-square)](LICENSE)
[![VS Code](https://img.shields.io/badge/VS_Code-1.104%2B-7B48E8.svg?style=flat-square)](https://code.visualstudio.com/)
[![Docs](https://img.shields.io/badge/docs-normahub.cc%2Fdocs-7B48E8.svg?style=flat-square)](https://normahub.cc/docs)

Официальное расширение для нативного подключения AI-моделей
[Norma](https://normahub.cc) (`Claude Opus 5.5`, `Claude Sonnet 5.5`,
`GPT-6.2 Sol`, `DeepSeek v4.1 Flash`, `Gemini 4`, `Grok 4.7`, `Kimi K3`,
`Qwen 3.8`) в **VS Code Chat (BYOK)**, Agent Mode, Tool Calling и боковую панель
отладки.

## Демо за 16 секунд

![Norma AI Gateway interactive IDE demo](https://raw.githubusercontent.com/normahubcc/normahub-vscode-extension/main/docs/assets/demo.gif)

## Интерфейс (Dark+ и Light+)

<picture>
  <source
    media="(prefers-color-scheme: dark)"
    srcset="https://raw.githubusercontent.com/normahubcc/normahub-vscode-extension/main/docs/assets/ui-showcase-dark.png"
  >
  <source
    media="(prefers-color-scheme: light)"
    srcset="https://raw.githubusercontent.com/normahubcc/normahub-vscode-extension/main/docs/assets/ui-showcase-light.png"
  >
  <img
    alt="Norma Sidebar UI Showcase"
    src="https://raw.githubusercontent.com/normahubcc/normahub-vscode-extension/main/docs/assets/ui-showcase-light.png"
  >
</picture>

## Зачем расширение, если есть встроенный VS Code BYOK

| Критерий | Встроенный BYOK | `normahub-ai-gateway v2` |
| --- | --- | --- |
| Список моделей | Ручной JSON | Автозагрузка `/public/models` |
| `claude-opus-5-5` | Ошибка chat API | Роутинг `/v1/messages` |
| Стриминг | Фиксир. endpoint | `/v1/responses` -> fallback |
| Инспекция и тест | Нет | `Models`, `Playground`, диагн. |
| Конфиги IDE | Нет | Мастер Continue/Claude/Codex |

## Возможности `v2.0.0`

- **Нативный Language Model Chat Provider (`vscode.lm`):** модели Norma
  появляются прямо в **Copilot Chat -> Manage Models**, Agent Mode и Inline Chat.
- **Безопасное хранение ключа:** ключ хранится в `vscode.SecretStorage`
  (OS Keychain) или `NORMAHUB_API_KEY`; `OPENAI_API_KEY` не читается.
- **Строгий CSP Webview (`4` вкладки):** `Connection` (диагностика и ключ),
  `Models` (поиск, фильтр по вендорам, контекст и цены `/1M`), `Playground`
  (стриминг, блоки кода с `Copy`, `Ctrl/Cmd+Enter`), `Setup` (1-click Copy URL
  под Cursor, Cline, Roo Code и Continue + мастер конфигов).
- **Cursor и Windsurf:** свой чат-пикер этих IDE использует Settings -> Models
  (OpenAI Base URL `https://api.normahub.cc/v1`), поэтому боковая панель
  помогает с проверкой ключа, подбором моделей и мастером конфигов.

## Быстрый старт

1. Скачайте `normahub-ai-gateway-2.0.0.vsix` со страницы
   [GitHub Releases (`v2.0.0`)](https://github.com/normahubcc/normahub-vscode-extension/releases/tag/v2.0.0)
   и установите локально (или через **Extensions: Install from VSIX...**):

   ```bash
   code --install-extension normahub-ai-gateway-2.0.0.vsix
   ```

   _(На [Open VSX](https://open-vsx.org/extension/normahub/normahub-ai-gateway)
   `normahub.normahub-ai-gateway` сейчас на версии `1.1.0` до обновления PAT
   публикации.)_

2. Откройте панель **Norma** в Activity Bar (или Copilot Chat ->
   **Manage Models -> Norma AI Gateway**) и сохраните API-ключ из
   [личного кабинета](https://normahub.cc/dashboard).

## Безопасность

- `normahub.baseUrl` имеет `"scope": "application"` — не может быть подменён
  через `.vscode/settings.json` открытого проекта.
- Принимается только `https:` (или loopback `http://`), отклоняются credentials
  в URL, query/fragment и link-local metadata IP (`169.254.169.254`).
- Запись конфигов в workspace заблокирована в **Untrusted Workspaces**.

## Разработка и упаковка

```bash
pnpm install --frozen-lockfile
pnpm run compile   # tsc --noEmit (extension + webview)
pnpm run lint      # biome check src test
pnpm test          # 23/23 node:test
pnpm run build     # esbuild (extension + webview)
pnpm audit --audit-level=moderate
pnpm exec vsce package --no-dependencies
```

[Лицензия MIT](LICENSE) · [Документация API](https://normahub.cc/docs)
