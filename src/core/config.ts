export const DEFAULT_BASE_URL = 'https://api.normahub.cc/v1';
export const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.normahub.cc';
export const DEFAULT_ORIGIN = 'https://api.normahub.cc';
export const DEFAULT_MODEL = 'claude-sonnet-5-5';
export const DEFAULT_FAST_MODEL = 'deepseek-v4.1-flash-1017';
export const DOCS_URL = 'https://normahub.cc/docs';
export const DASHBOARD_URL = 'https://normahub.cc/dashboard';

export interface BaseUrlValidationResult {
    ok: boolean;
    url: string;
    origin: string;
    anthropicBaseUrl: string;
    isCustomHost: boolean;
    error?: string;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const KEY_PATTERN = /^[\x21-\x7E]+$/;

function isLinkLocalMetadataHost(hostname: string): boolean {
    const clean = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return clean.startsWith('169.254.') || clean.startsWith('fe80:');
}

export function validateBaseUrl(raw?: string): BaseUrlValidationResult {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) {
        return {
            ok: true,
            url: DEFAULT_BASE_URL,
            origin: DEFAULT_ORIGIN,
            anthropicBaseUrl: DEFAULT_ANTHROPIC_BASE_URL,
            isCustomHost: false,
        };
    }

    if (trimmed.includes('#') || trimmed.includes('?')) {
        return {
            ok: false,
            url: DEFAULT_BASE_URL,
            origin: DEFAULT_ORIGIN,
            anthropicBaseUrl: DEFAULT_ANTHROPIC_BASE_URL,
            isCustomHost: true,
            error: 'Gateway URL must not contain query parameters or #fragments.',
        };
    }

    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        return {
            ok: false,
            url: DEFAULT_BASE_URL,
            origin: DEFAULT_ORIGIN,
            anthropicBaseUrl: DEFAULT_ANTHROPIC_BASE_URL,
            isCustomHost: true,
            error: 'Invalid gateway URL format.',
        };
    }

    if (parsed.username || parsed.password) {
        return {
            ok: false,
            url: DEFAULT_BASE_URL,
            origin: DEFAULT_ORIGIN,
            anthropicBaseUrl: DEFAULT_ANTHROPIC_BASE_URL,
            isCustomHost: true,
            error: 'Gateway URL must not embed credentials.',
        };
    }

    const hostLower = parsed.hostname.toLowerCase();
    if (isLinkLocalMetadataHost(hostLower)) {
        return {
            ok: false,
            url: DEFAULT_BASE_URL,
            origin: DEFAULT_ORIGIN,
            anthropicBaseUrl: DEFAULT_ANTHROPIC_BASE_URL,
            isCustomHost: true,
            error: 'Link-local / cloud metadata hosts are blocked.',
        };
    }

    const isLoopback = LOOPBACK_HOSTS.has(hostLower);
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
        return {
            ok: false,
            url: DEFAULT_BASE_URL,
            origin: DEFAULT_ORIGIN,
            anthropicBaseUrl: DEFAULT_ANTHROPIC_BASE_URL,
            isCustomHost: true,
            error: 'Only HTTPS URLs are allowed (HTTP is permitted only for localhost/127.0.0.1).',
        };
    }

    const pathname = parsed.pathname.replace(/\/+$/, '');
    const normalizedUrl = `${parsed.origin}${pathname}`;
    const anthropicPath = pathname.endsWith('/v1') ? pathname.slice(0, -3) : pathname;
    const anthropicBaseUrl = `${parsed.origin}${anthropicPath}`;

    return {
        ok: true,
        url: normalizedUrl,
        origin: parsed.origin,
        anthropicBaseUrl,
        isCustomHost: parsed.origin !== DEFAULT_ORIGIN,
    };
}

export function normalizeBaseUrl(baseUrl?: string): string {
    const validated = validateBaseUrl(baseUrl);
    if (!validated.ok) {
        throw new Error(validated.error ?? 'Invalid gateway URL');
    }
    return validated.url;
}

export type ApiKeySource = 'secretStorage' | 'env' | 'none';

export interface ApiKeySources {
    secret?: string;
    env?: Record<string, string | undefined>;
}

export interface ResolvedApiKey {
    key: string;
    source: ApiKeySource;
}

export function validateApiKey(raw?: string): { ok: boolean; error?: string } {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) {
        return { ok: false, error: 'API key cannot be empty.' };
    }
    if (!KEY_PATTERN.test(trimmed)) {
        return {
            ok: false,
            error: 'API key contains whitespace or non-printable control characters.',
        };
    }
    return { ok: true };
}

/** Resolve API key: SecretStorage wins over NORMAHUB_API_KEY. Never reads OPENAI_API_KEY. */
export function resolveApiKey(sources: ApiKeySources): ResolvedApiKey {
    const secret = (sources.secret ?? '').trim();
    if (secret) {
        return { key: secret, source: 'secretStorage' };
    }
    const env = sources.env ?? {};
    const envKey = (env.NORMAHUB_API_KEY ?? '').trim();
    if (envKey) {
        return { key: envKey, source: 'env' };
    }
    return { key: '', source: 'none' };
}

export function maskApiKey(apiKey?: string): string {
    const key = (apiKey ?? '').trim();
    if (!key) {
        return 'Not configured';
    }
    if (key.length <= 12) {
        return '••••';
    }
    return `${key.slice(0, 8)}...${key.slice(-4)}`;
}

export function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
