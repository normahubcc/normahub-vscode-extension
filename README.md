# NormaHub AI Gateway for Cursor & VS Code

Официальное расширение для подключения прямого AI-шлюза [NormaHub](https://normahub.cc) в кодовые редакторы **Cursor**, **Windsurf**, **VS Code** и **VSCodium** без использования VPN.

---

## Возможности

* **Прямой сетевой маршрут в РФ без VPN:** Прямое обращение к `Claude Sonnet 5.5`, `GPT-6 Astra`, `DeepSeek v4.1 Flash` и `Claude Opus 5` с сетевой задержкой 35–45 мс.
* **Безопасное хранение ключей:** API-ключ сохраняется в нативном системном хранилище (`SecretStorage` / OS Keychain), а не в открытом виде в настройках. В генерируемые файлы проекта ключ не записывается — там остаётся плейсхолдер, который вы вставляете вручную.
* **Встроенный AI Playground в Sidebar:**
  * Потоковый стриминг ответов (SSE).
  * Замер реального времени до первого токена (TTFT).
  * Подсчет затраченного времени.
* **Контекстные команды анализа кода (Context Menu):**
  * `NormaHub: Объяснить выделенный код` (глубокий технический разбор архитектуры и краевых случаев).
  * `NormaHub: Сгенерировать тесты для выделенного кода` (генерация unit-тестов pytest / vitest).
* **Генерация конфигураций проекта в 1 клик:**
  * `.cursorrules` и `.cursor/rules/normahub.mdc` (Cursor).
  * `.windsurfrules` (Windsurf Cascade).
  * `.aider.conf.yml` (Aider CLI).
  * `cline_custom_modes.json` и `.clinerules` (Cline).
  * `.env.normahub.example` (шаблон переменных окружения).
* **Сетевая диагностика:** Замер времени отклика до настроенного эндпоинта (`normahub.baseUrl`, по умолчанию `api.normahub.cc/v1`) прямо из боковой панели. Ответ с кодом не 2xx (например, 404/500) помечается как ошибка, а не как «шлюз доступен».

---

## Установка

### Установка из файла VSIX

```bash
# Установка в Cursor
cursor --install-extension normahub-ai-gateway-1.1.1.vsix

# Установка в VS Code
code --install-extension normahub-ai-gateway-1.1.1.vsix
```

Либо через графический интерфейс:
1. `Ctrl+Shift+X` (вкладка Extensions).
2. Нажмите меню `...` в правом верхнем углу.
3. Выберите **Install from VSIX...** и укажите файл `normahub-ai-gateway-1.1.1.vsix`.

---

## Настройка

1. Откройте вкладку **NormaHub** в боковой панели Activity Bar.
2. Введите API-ключ шлюза (`nr_hub_...`) и нажмите **Сохранить в SecretStorage**.
3. Выберите активную рабочую модель (`Claude Sonnet 5.5` или `DeepSeek v4.1 Flash`).
4. Нажмите **Сгенерировать конфиги** для интеграции со всеми AI-ассистентами в текущем проекте.

---

## Публикация

### 1. Open-VSX Registry (Cursor, Windsurf, VSCodium)

```bash
npx ovsx publish normahub-ai-gateway-1.1.1.vsix -p <OPEN_VSX_TOKEN>
```

### 2. Visual Studio Marketplace (VS Code)

```bash
npx @vscode/vsce publish --packagePath normahub-ai-gateway-1.1.1.vsix -p <VSCE_PAT>
```

---

## Сборка из исходников

```bash
pnpm install --frozen-lockfile
pnpm run compile   # проверка типов (tsc --noEmit)
pnpm test          # unit-тесты (node:test), VS Code не требуется
pnpm run build     # сборка dist/extension.js (esbuild)
python3 build_vsix.py
```

> Тесты запускаются на Node.js и не требуют установленного VS Code: чистая логика
> (конфиг, HTTP-ошибки, SSE-парсер, генератор конфигов) вынесена в `src/lib`.

---

## FAQ: Часто задаваемые вопросы

### Как использовать Claude Sonnet 5.5 и DeepSeek в Cursor и VS Code в России без VPN?
Установите расширение `normahub-ai-gateway-1.1.1.vsix` через `cursor --install-extension normahub-ai-gateway-1.1.1.vsix`. Введите ваш API-ключ в боковой панели NormaHub. Расширение направляет сетевые запросы напрямую на `https://api.normahub.cc/v1` с сетевой задержкой 35–45 мс без использования сторонних VPN.

### Как автоматически сгенерировать .cursorrules и .windsurfrules для проекта?
В боковой панели расширения нажмите кнопку **Сгенерировать конфиги**. Плагин автоматически создаст в корне открытого воркспейса:
- `.cursorrules` и `.cursor/rules/normahub.mdc` для Cursor
- `.windsurfrules` для Windsurf Cascade
- `.aider.conf.yml` для консольного AI-ассистента Aider
- `cline_custom_modes.json` для расширения Cline

### Где и как хранится API-ключ в расширении?
Ключ сохраняется исключительно в защищенном нативном системном хранилище операционной системы (`vscode.SecretStorage` / OS Keychain / Linux Secret Service / Windows Credential Manager). Он никогда не записывается в открытом виде в `settings.json` и не попадает в генерируемые конфиги проекта (`.cursorrules`, `.aider.conf.yml`, `.env.normahub.example` — там остаётся плейсхолдер `nr_hub_YOUR_API_KEY`).

Дополнительно можно задать ключ переменной окружения `NORMAHUB_API_KEY` (полезно для CI). Переменная `OPENAI_API_KEY` намеренно **не** используется: иначе сторонний ключ OpenAI мог бы уйти на шлюз NormaHub.

### Как измерить сетевую задержку до первого токена (TTFT)?
В боковой панели расширения встроен AI Playground. При отправке тестового промпта фиксируется реальное время ответа (Time To First Token) в миллисекундах и пинг до серверов шлюза.
