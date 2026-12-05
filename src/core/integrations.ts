import {
    DEFAULT_BASE_URL,
    DEFAULT_FAST_MODEL,
    DEFAULT_MODEL,
    validateBaseUrl,
} from './config';

export type SupportedIntegrationId = 'continue' | 'claude-code' | 'codex' | 'aider';

export interface IntegrationFileSpec {
    id: SupportedIntegrationId;
    label: string;
    description: string;
    relativePath: string;
    content: string;
    secretSafeNote: string;
}

export interface IntegrationInput {
    baseUrl?: string;
    defaultModel?: string;
    fastModel?: string;
}

const SAFE_MODEL_ID_RE = /^[A-Za-z0-9._/@-]+$/;

function sanitizeModelId(raw: string | undefined, fallback: string): string {
    const trimmed = (raw ?? '').trim();
    if (!trimmed || !SAFE_MODEL_ID_RE.test(trimmed)) {
        return fallback;
    }
    return trimmed;
}

/**
 * Generates verified configuration files for real external AI coding tools.
 * Never embeds plaintext API keys and never emits bogus rules files (.cursorrules/.windsurfrules).
 */
export function buildIntegrationFiles(input: IntegrationInput): IntegrationFileSpec[] {
    const validated = validateBaseUrl(input.baseUrl);
    const openAiUrl = validated.ok ? validated.url : DEFAULT_BASE_URL;
    const anthropicUrl = validated.ok ? validated.anthropicBaseUrl : 'https://api.normahub.cc';
    const primary = sanitizeModelId(input.defaultModel, DEFAULT_MODEL);
    const fast = sanitizeModelId(input.fastModel, DEFAULT_FAST_MODEL);

    const continueSecret = `\${${'{'} secrets.NORMAHUB_API_KEY }}`;
    const continueYaml = [
        'name: NormaHub Local Config',
        'version: 1.0.0',
        'schema: v1',
        'models:',
        `  - name: NormaHub (${primary})`,
        '    provider: openai',
        `    model: ${primary}`,
        `    apiBase: ${openAiUrl}`,
        `    apiKey: ${continueSecret}`,
        '    roles:',
        '      - chat',
        '      - edit',
        '      - apply',
        `  - name: NormaHub Fast (${fast})`,
        '    provider: openai',
        `    model: ${fast}`,
        `    apiBase: ${openAiUrl}`,
        `    apiKey: ${continueSecret}`,
        '    roles:',
        '      - autocomplete',
        '      - summarize',
        '',
    ].join('\n');

    const claudeLocal = JSON.stringify(
        {
            env: {
                ANTHROPIC_BASE_URL: anthropicUrl,
                CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY: '1',
                CLAUDE_CODE_DISABLE_1M_CONTEXT: '1',
                ANTHROPIC_DEFAULT_SONNET_MODEL: 'claude-sonnet-5-5',
                ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5-5',
                ANTHROPIC_DEFAULT_HAIKU_MODEL: 'claude-fable-5',
            },
            model: primary.startsWith('claude') ? primary : 'claude-sonnet-5-5',
        },
        null,
        2
    );

    const codexModel = primary.startsWith('claude') ? 'gpt-6.2-sol' : primary;
    const codexToml = [
        '# Reference config snippet for ~/.codex/config.toml (export NORMAHUB_API_KEY in your shell)',
        `model = "${codexModel}"`,
        'model_provider = "normahub"',
        '',
        '[model_providers.normahub]',
        'name = "NormaHub"',
        `base_url = "${openAiUrl}"`,
        'wire_api = "responses"',
        'env_key = "NORMAHUB_API_KEY"',
        '',
    ].join('\n');

    const aiderYml = [
        '# Aider configuration referencing NORMAHUB_API_KEY from environment (no plaintext secret)',
        `openai-api-base: ${openAiUrl}`,
        `model: openai/${primary === 'claude-opus-5-5' ? DEFAULT_MODEL : primary}`,
        `weak-model: openai/${fast}`,
        'auto-commits: false',
        '',
    ].join('\n');

    return [
        {
            id: 'continue',
            label: 'Continue (.continue/config.yaml)',
            description: `Workspace config using ${continueSecret}`,
            relativePath: '.continue/config.yaml',
            content: continueYaml,
            secretSafeNote: 'Add your API key once in Continue Secrets or NORMAHUB_API_KEY env.',
        },
        {
            id: 'claude-code',
            label: 'Claude Code (.claude/settings.local.json)',
            description: 'Gitignored project settings (ANTHROPIC_BASE_URL without /v1)',
            relativePath: '.claude/settings.local.json',
            content: `${claudeLocal}\n`,
            secretSafeNote:
                'Set ANTHROPIC_AUTH_TOKEN via install_scripts or shell env (not written here).',
        },
        {
            id: 'codex',
            label: 'Codex CLI (.codex/config.toml)',
            description: 'Project/reference config with wire_api="responses" and env_key',
            relativePath: '.codex/config.toml',
            content: codexToml,
            secretSafeNote: 'Uses env_key = "NORMAHUB_API_KEY" (never stores raw secrets in git).',
        },
        {
            id: 'aider',
            label: 'Aider (.aider.conf.yml)',
            description: 'Clean Aider YAML referencing OPENAI_API_KEY / environment',
            relativePath: '.aider.conf.yml',
            content: aiderYml,
            secretSafeNote: 'Export OPENAI_API_KEY=$NORMAHUB_API_KEY before running aider.',
        },
    ];
}

export function buildIdeGuideMarkdown(input: IntegrationInput): string {
    const validated = validateBaseUrl(input.baseUrl);
    const openAiUrl = validated.ok ? validated.url : DEFAULT_BASE_URL;
    const anthropicUrl = validated.ok ? validated.anthropicBaseUrl : 'https://api.normahub.cc';
    const primary = sanitizeModelId(input.defaultModel, DEFAULT_MODEL);
    const fast = sanitizeModelId(input.fastModel, DEFAULT_FAST_MODEL);

    return [
        '# NormaHub AI Gateway — IDE / Assistant Setup Guide',
        '',
        '## Cursor / Windsurf / Cline / Roo Code',
        '',
        'These editors configure OpenAI-compatible providers in their Settings UI rather than `.rules` files:',
        '',
        `- **Provider Type:** OpenAI Compatible`,
        `- **Base URL:** \`${openAiUrl}\``,
        `- **API Key:** Use your key from SecretStorage / https://normahub.cc/dashboard`,
        `- **Recommended Primary Model:** \`${primary}\``,
        `- **Recommended Fast Model:** \`${fast}\``,
        `- **Claude Opus 5.5 Note:** \`claude-opus-5-5\` uses Anthropic \`/v1/messages\` (\`${anthropicUrl}\` without \`/v1\`).`,
        '',
        '## VS Code Copilot Chat (BYOK)',
        '',
        'In VS Code `1.104+`, open the Chat model picker -> **Manage Models** -> **NormaHub AI Gateway** to use live catalog models natively with Agent Mode and Tool Calling.',
        '',
    ].join('\n');
}
