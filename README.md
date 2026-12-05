# NormaHub AI Gateway for VS Code, Cursor & Windsurf

Официальное расширение для нативного подключения AI-моделей
[NormaHub](https://normahub.cc) (`Claude Opus 5.5`, `Claude Sonnet 5.5`,
`GPT-6.2 Sol`, `DeepSeek v4.1 Flash`, `Gemini 4`, `Grok 4.7`, `Kimi K3`,
`Qwen 3.8`) напрямую в VS Code Chat (BYOK), Agent Mode и ассистентов кода.

- Документация API: [normahub.cc/docs](https://normahub.cc/docs)
- Личный кабинет: [normahub.cc/dashboard](https://normahub.cc/dashboard)

---

## Возможности `v2.0.0`

- **Нативный VS Code Language Model Chat Provider (BYOK):** поддержка API
  `vscode.lm.registerLanguageModelChatProvider` (`VS Code 1.104+`). Модели
  NormaHub работают прямо в Chat, Agent Mode, Tool Calling и Inline Chat.
- **Автоматический роутинг по живому каталогу:** расширение загружает
  `/api/v1/public/models` с TTL-кэшем, фильтрует медиа/видео-модели и само
  выбирает нужный протокол (`POST /v1/messages` для `claude-opus-5-5`,
  `POST /v1/responses` для стриминга, `POST /v1/chat/completions` для tool
  calling с безопасным fallback при `503 streaming_not_enabled`).
- **Безопасное хранение ключа:** ключ хранится в `vscode.SecretStorage`
  (OS Keychain) или в переменной `NORMAHUB_API_KEY`; `OPENAI_API_KEY`
  намеренно не читается.
- **Sidebar Playground с защитой CSP:** выделенный браузерный бандл, строгий
  `Content-Security-Policy` с одноразовым `nonce`, нулевая HTML-интерполяция,
  отмена генерации (`AbortController`), сохранение вкладок через
  `vscode.getState/setState`.
- **Проверенные помощники настройки (`vscode.workspace.fs`):** неразрушающий
  выбор конфигов без открытых секретов — Continue (`.continue/config.yaml`),
  Claude Code (`.claude/settings.local.json`), Codex CLI (`.codex/config.toml`),
  Aider (`.aider.conf.yml`) + подробная инструкция для Cursor/Windsurf/Cline.
- **Двухступенчатая диагностика:** проверка `/health` + реальный запрос с
  `Authorization: Bearer` к `/v1/models` (`401`/`402`/`403`/`429`).

---

## Быстрый старт

1. Установите расширение из **VS Code Marketplace** или **Open VSX**, либо
   вручную из релизного `.vsix`:

   ```bash
   code --install-extension normahub-ai-gateway-2.0.0.vsix
   ```

1. Откройте боковую панель **NormaHub** (или в Copilot Chat: **Manage Models**
   -> **NormaHub AI Gateway**) и сохраните API-ключ из
   [личного кабинета](https://normahub.cc/dashboard).

---

## Разработка и проверки

```bash
pnpm install --frozen-lockfile
pnpm run compile   # tsc --noEmit (extension + webview)
pnpm run lint      # biome check src test
pnpm test          # unit + provider тесты (node --test)
pnpm run build     # esbuild бандлы (extension + webview)
pnpm audit --audit-level=moderate
pnpm exec vsce package --no-dependencies
```

---

## Безопасность

- Настройка `normahub.baseUrl` ограничена `"scope": "application"` и не
  может быть подменена через `.vscode/settings.json` открытого репозитория.
- Разрешён только `https:` (либо `http://localhost` / `http://127.0.0.1`),
  блокируются query/`#fragment`, встроенные учётные данные и metadata-IP.
- В недоверенных пространствах (`Untrusted Workspaces`) запись файлов в проект
  заблокирована.

## Лицензия

[MIT](LICENSE)
