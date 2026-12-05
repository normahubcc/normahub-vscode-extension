// Pure configuration helpers. No `vscode` import so they can be unit-tested
// with plain node:test without launching the editor.

export const DEFAULT_BASE_URL = 'https://api.normahub.cc/v1';
export const DEFAULT_MODEL = 'claude-sonnet-5-5';
export const DEFAULT_FAST_MODEL = 'deepseek-v4.1-flash';

/** Normalize a user-provided base URL: trim whitespace and drop trailing slashes
 * so that appending `/chat/completions` never produces a double slash. */
export function normalizeBaseUrl(baseUrl?: string): string {
    const raw = (baseUrl || '').trim();
    if (!raw) {
        return DEFAULT_BASE_URL;
    }
    return raw.replace(/\/+$/, '');
}

export function buildChatCompletionsUrl(baseUrl?: string): string {
    return `${normalizeBaseUrl(baseUrl)}/chat/completions`;
}

export function buildModelsUrl(baseUrl?: string): string {
    return `${normalizeBaseUrl(baseUrl)}/models`;
}

export interface ApiKeySources {
    /** Value read from vscode.SecretStorage. */
    secret?: string;
    /** Environment variables (defaults to an empty map for testability). */
    env?: Record<string, string | undefined>;
}

/** Resolve the API key: SecretStorage wins, then the dedicated NORMAHUB_API_KEY
 * variable. A generic OPENAI_API_KEY is intentionally NOT used, because silently
 * forwarding a third-party OpenAI key to the NormaHub gateway would leak it. */
export function resolveApiKey(sources: ApiKeySources): string {
    const secret = (sources.secret || '').trim();
    if (secret) {
        return secret;
    }
    const env = sources.env || {};
    const envKey = (env.NORMAHUB_API_KEY || '').trim();
    return envKey;
}

/** Mask a secret for display. Short keys are fully redacted instead of being
 * partially echoed, which previously revealed the whole value. */
export function maskApiKey(apiKey?: string): string {
    const key = (apiKey || '').trim();
    if (!key) {
        return 'Ключ не задан';
    }
    if (key.length <= 12) {
        return '••••';
    }
    return `${key.slice(0, 8)}...${key.slice(-4)}`;
}
