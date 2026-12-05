import { DEFAULT_ORIGIN } from './config';

export type ModelProtocol = 'anthropic-messages' | 'openai-responses' | 'openai-chat';

export interface NormaHubModel {
    id: string;
    displayName: string;
    vendor: string;
    endpoints: string[];
    protocol: ModelProtocol;
    supportsResponses: boolean;
    supportsChatCompletions: boolean;
    supportsMessages: boolean;
    toolCalling: boolean;
    vision: boolean;
    reasoning: boolean;
    contextWindow: number;
    maxOutputTokens: number;
    inputPricePerMillion: number | null;
    outputPricePerMillion: number | null;
    cachedInputPricePerMillion: number | null;
    featured: boolean;
}

export interface CatalogLoadResult {
    models: NormaHubModel[];
    source: 'live' | 'cache' | 'fallback';
    fetchedAt: number;
    warning?: string;
}

interface RawCatalogModel {
    id?: unknown;
    display_name?: unknown;
    provider_display_name?: unknown;
    owned_by?: unknown;
    endpoints?: unknown;
    capabilities?: {
        tools?: unknown;
        vision?: unknown;
        reasoning?: unknown;
    };
    context_window?: unknown;
    max_output_tokens?: unknown;
    pricing?: {
        input_price_per_million?: unknown;
        output_price_per_million?: unknown;
        input_price_per_million_cached?: unknown;
        image_price?: unknown;
        video_price_480p_per_sec?: unknown;
        video_price_720p_per_sec?: unknown;
        video_price_1080p_per_sec?: unknown;
        video_price_4k_per_sec?: unknown;
        is_featured?: unknown;
    };
}

export const FALLBACK_MODELS: readonly NormaHubModel[] = [
    {
        id: 'claude-sonnet-5-5',
        displayName: 'Claude Sonnet 5.5',
        vendor: 'Anthropic',
        endpoints: ['/v1/responses', '/v1/chat/completions', '/v1/messages'],
        protocol: 'openai-responses',
        supportsResponses: true,
        supportsChatCompletions: true,
        supportsMessages: true,
        toolCalling: true,
        vision: false,
        reasoning: true,
        contextWindow: 1_000_000,
        maxOutputTokens: 128_000,
        inputPricePerMillion: 0.16,
        outputPricePerMillion: 0.7,
        cachedInputPricePerMillion: 0.04,
        featured: false,
    },
    {
        id: 'claude-opus-5-5',
        displayName: 'Claude Opus 5.5',
        vendor: 'Anthropic',
        endpoints: ['/v1/messages'],
        protocol: 'anthropic-messages',
        supportsResponses: false,
        supportsChatCompletions: false,
        supportsMessages: true,
        toolCalling: true,
        vision: false,
        reasoning: true,
        contextWindow: 1_000_000,
        maxOutputTokens: 128_000,
        inputPricePerMillion: 0.4,
        outputPricePerMillion: 2.0,
        cachedInputPricePerMillion: null,
        featured: false,
    },
    {
        id: 'claude-fable-5',
        displayName: 'Claude Fable 5',
        vendor: 'Anthropic',
        endpoints: ['/v1/responses', '/v1/chat/completions', '/v1/messages'],
        protocol: 'openai-responses',
        supportsResponses: true,
        supportsChatCompletions: true,
        supportsMessages: true,
        toolCalling: true,
        vision: false,
        reasoning: true,
        contextWindow: 1_000_000,
        maxOutputTokens: 128_000,
        inputPricePerMillion: 0.55,
        outputPricePerMillion: 2.69,
        cachedInputPricePerMillion: 0.3,
        featured: true,
    },
    {
        id: 'gpt-6.2-sol',
        displayName: 'GPT-6.2 Sol',
        vendor: 'OpenAI',
        endpoints: ['/v1/responses', '/v1/chat/completions'],
        protocol: 'openai-responses',
        supportsResponses: true,
        supportsChatCompletions: true,
        supportsMessages: false,
        toolCalling: true,
        vision: false,
        reasoning: true,
        contextWindow: 512_000,
        maxOutputTokens: 128_000,
        inputPricePerMillion: null,
        outputPricePerMillion: null,
        cachedInputPricePerMillion: null,
        featured: false,
    },
    {
        id: 'gpt-6-astra',
        displayName: 'GPT-6 Astra',
        vendor: 'OpenAI',
        endpoints: ['/v1/responses', '/v1/chat/completions'],
        protocol: 'openai-responses',
        supportsResponses: true,
        supportsChatCompletions: true,
        supportsMessages: false,
        toolCalling: true,
        vision: false,
        reasoning: true,
        contextWindow: 512_000,
        maxOutputTokens: 128_000,
        inputPricePerMillion: 0.35,
        outputPricePerMillion: 1.4,
        cachedInputPricePerMillion: 0.035,
        featured: true,
    },
    {
        id: 'deepseek-v4.1-flash-1017',
        displayName: 'DeepSeek v4.1 Flash',
        vendor: 'DeepSeek',
        endpoints: ['/v1/responses', '/v1/chat/completions'],
        protocol: 'openai-responses',
        supportsResponses: true,
        supportsChatCompletions: true,
        supportsMessages: false,
        toolCalling: true,
        vision: false,
        reasoning: true,
        contextWindow: 1_000_000,
        maxOutputTokens: 64_000,
        inputPricePerMillion: 0.04,
        outputPricePerMillion: 0.12,
        cachedInputPricePerMillion: 0.006,
        featured: false,
    },
    {
        id: 'gemini-4-hydrogen',
        displayName: 'Gemini 4 Hydrogen',
        vendor: 'Google',
        endpoints: ['/v1/responses', '/v1/chat/completions'],
        protocol: 'openai-responses',
        supportsResponses: true,
        supportsChatCompletions: true,
        supportsMessages: false,
        toolCalling: true,
        vision: false,
        reasoning: true,
        contextWindow: 1_048_576,
        maxOutputTokens: 65_536,
        inputPricePerMillion: null,
        outputPricePerMillion: null,
        cachedInputPricePerMillion: null,
        featured: false,
    },
    {
        id: 'grok-4.7',
        displayName: 'Grok 4.7',
        vendor: 'xAI',
        endpoints: ['/v1/responses', '/v1/chat/completions'],
        protocol: 'openai-responses',
        supportsResponses: true,
        supportsChatCompletions: true,
        supportsMessages: false,
        toolCalling: true,
        vision: false,
        reasoning: true,
        contextWindow: 500_000,
        maxOutputTokens: 64_000,
        inputPricePerMillion: null,
        outputPricePerMillion: null,
        cachedInputPricePerMillion: null,
        featured: false,
    },
    {
        id: 'kimi-k3',
        displayName: 'Kimi K3',
        vendor: 'Moonshot',
        endpoints: ['/v1/responses', '/v1/chat/completions'],
        protocol: 'openai-responses',
        supportsResponses: true,
        supportsChatCompletions: true,
        supportsMessages: false,
        toolCalling: true,
        vision: false,
        reasoning: true,
        contextWindow: 1_000_000,
        maxOutputTokens: 64_000,
        inputPricePerMillion: null,
        outputPricePerMillion: null,
        cachedInputPricePerMillion: null,
        featured: false,
    },
    {
        id: 'qwen3.8-flash',
        displayName: 'Qwen 3.8 Flash',
        vendor: 'Qwen',
        endpoints: ['/v1/responses', '/v1/chat/completions'],
        protocol: 'openai-responses',
        supportsResponses: true,
        supportsChatCompletions: true,
        supportsMessages: false,
        toolCalling: true,
        vision: false,
        reasoning: true,
        contextWindow: 262_144,
        maxOutputTokens: 32_768,
        inputPricePerMillion: null,
        outputPricePerMillion: null,
        cachedInputPricePerMillion: null,
        featured: false,
    },
];

function parsePositivePrice(raw: unknown): number | null {
    if (raw === null || raw === undefined || typeof raw === 'boolean') {
        return null;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        return null;
    }
    return parsed;
}

function parsePositiveInt(raw: unknown, fallback: number): number {
    if (typeof raw === 'boolean' || raw === null || raw === undefined) {
        return fallback;
    }
    if (typeof raw === 'string' && !raw.trim()) {
        return fallback;
    }
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) {
        return fallback;
    }
    return Math.floor(num);
}

function inferVendor(id: string, providerDisplayName: unknown, ownedBy: unknown): string {
    if (typeof providerDisplayName === 'string' && providerDisplayName.trim()) {
        return providerDisplayName.trim();
    }
    const slug = id.toLowerCase();
    if (slug.startsWith('claude')) return 'Anthropic';
    if (slug.startsWith('gpt')) return 'OpenAI';
    if (slug.startsWith('gemini')) return 'Google';
    if (slug.startsWith('deepseek')) return 'DeepSeek';
    if (slug.startsWith('grok')) return 'xAI';
    if (slug.startsWith('kimi')) return 'Moonshot';
    if (slug.startsWith('qwen')) return 'Qwen';
    if (slug.startsWith('glm')) return 'Z.ai';
    if (typeof ownedBy === 'string' && ownedBy.trim()) {
        return ownedBy.trim();
    }
    return 'NormaHub';
}

function isMediaOrVideoModel(id: string, raw: RawCatalogModel, endpoints: string[]): boolean {
    const slug = id.toLowerCase();
    if (slug.includes('image') || slug.includes('video')) {
        return true;
    }
    if (endpoints.some((ep) => ep.includes('/images') || ep.includes('/video'))) {
        return true;
    }
    const pricing = raw.pricing;
    if (pricing && typeof pricing === 'object') {
        if (
            parsePositivePrice(pricing.image_price) !== null ||
            parsePositivePrice(pricing.video_price_480p_per_sec) !== null ||
            parsePositivePrice(pricing.video_price_720p_per_sec) !== null ||
            parsePositivePrice(pricing.video_price_1080p_per_sec) !== null ||
            parsePositivePrice(pricing.video_price_4k_per_sec) !== null
        ) {
            return true;
        }
    }
    return false;
}

export function normalizeCatalogPayload(payload: unknown): NormaHubModel[] {
    if (!payload || typeof payload !== 'object') {
        return [];
    }
    const record = payload as Record<string, unknown>;
    const rawList = Array.isArray(record.models)
        ? record.models
        : Array.isArray(record.data)
          ? record.data
          : [];

    const out: NormaHubModel[] = [];
    const seenIds = new Set<string>();
    for (const entry of rawList) {
        if (!entry || typeof entry !== 'object') {
            continue;
        }
        const raw = entry as RawCatalogModel;
        const id = typeof raw.id === 'string' ? raw.id.trim() : '';
        if (!id || seenIds.has(id)) {
            continue;
        }
        const endpoints = Array.isArray(raw.endpoints)
            ? raw.endpoints
                  .filter((ep): ep is string => typeof ep === 'string' && ep.trim().length > 0)
                  .map((ep) => ep.trim().toLowerCase())
            : ['/v1/responses', '/v1/chat/completions'];

        if (isMediaOrVideoModel(id, raw, endpoints)) {
            continue;
        }

        const supportsMessages = endpoints.includes('/v1/messages');
        const supportsChatCompletions = endpoints.includes('/v1/chat/completions');
        const supportsResponses = endpoints.includes('/v1/responses');
        if (!supportsMessages && !supportsChatCompletions && !supportsResponses) {
            continue;
        }
        seenIds.add(id);

        // Route strictly by endpoints[]: e.g. claude-opus-5-5 exposes only /v1/messages.
        let protocol: ModelProtocol = 'openai-chat';
        if (supportsMessages && !supportsChatCompletions && !supportsResponses) {
            protocol = 'anthropic-messages';
        } else if (supportsResponses) {
            protocol = 'openai-responses';
        } else if (supportsChatCompletions) {
            protocol = 'openai-chat';
        } else if (supportsMessages) {
            protocol = 'anthropic-messages';
        }

        const displayName =
            typeof raw.display_name === 'string' && raw.display_name.trim()
                ? raw.display_name.trim()
                : id;
        const contextWindow = parsePositiveInt(raw.context_window, 128_000);
        const rawMaxOut = parsePositiveInt(raw.max_output_tokens, 64_000);
        const maxOutputTokens = Math.min(rawMaxOut, contextWindow);

        const caps = raw.capabilities && typeof raw.capabilities === 'object' ? raw.capabilities : {};
        const pricing = raw.pricing && typeof raw.pricing === 'object' ? raw.pricing : {};

        out.push({
            id,
            displayName,
            vendor: inferVendor(id, raw.provider_display_name, raw.owned_by),
            endpoints,
            protocol,
            supportsResponses,
            supportsChatCompletions,
            supportsMessages,
            toolCalling: caps.tools !== false,
            vision: caps.vision === true,
            reasoning: caps.reasoning === true,
            contextWindow,
            maxOutputTokens,
            inputPricePerMillion: parsePositivePrice(pricing.input_price_per_million),
            outputPricePerMillion: parsePositivePrice(pricing.output_price_per_million),
            cachedInputPricePerMillion: parsePositivePrice(pricing.input_price_per_million_cached),
            featured: pricing.is_featured === true,
        });
    }
    return out;
}

export class CatalogService {
    private static readonly TTL_MS = 15 * 60 * 1000;
    private static readonly FAILURE_COOLDOWN_MS = 60 * 1000;
    private cache: { key: string; models: NormaHubModel[]; fetchedAt: number } | null = null;
    private readonly inflight = new Map<string, Promise<CatalogLoadResult>>();
    private readonly cooldownUntil = new Map<string, number>();
    private cacheGeneration = 0;

    constructor(private readonly fetchImpl: typeof fetch = fetch) {}

    clearCache(): void {
        this.cacheGeneration++;
        this.cache = null;
        this.cooldownUntil.clear();
    }

    findCachedModel(modelId: string): NormaHubModel | undefined {
        const list = this.cache?.models ?? FALLBACK_MODELS;
        return list.find((m) => m.id === modelId) ?? FALLBACK_MODELS.find((m) => m.id === modelId);
    }

    private resolveCatalogEndpoint(originOrUrl: string): { cacheKey: string; url: string } {
        const clean = originOrUrl.trim().replace(/\/+$/, '') || DEFAULT_ORIGIN;
        if (clean.endsWith('/api/v1/public/models')) {
            return { cacheKey: clean, url: clean };
        }
        const url = `${clean}/api/v1/public/models`;
        return { cacheKey: url, url };
    }

    async load(originOrUrl = DEFAULT_ORIGIN, forceRefresh = false): Promise<CatalogLoadResult> {
        const { cacheKey, url } = this.resolveCatalogEndpoint(originOrUrl);
        const now = Date.now();
        if (
            !forceRefresh &&
            this.cache &&
            this.cache.key === cacheKey &&
            now - this.cache.fetchedAt < CatalogService.TTL_MS
        ) {
            return {
                models: this.cache.models,
                source: 'cache',
                fetchedAt: this.cache.fetchedAt,
            };
        }

        const coolUntil = this.cooldownUntil.get(cacheKey) ?? 0;
        if (!forceRefresh && coolUntil > now) {
            if (this.cache && this.cache.key === cacheKey) {
                return {
                    models: this.cache.models,
                    source: 'cache',
                    fetchedAt: this.cache.fetchedAt,
                    warning: 'Using cached catalog (upstream cooldown active)',
                };
            }
            return {
                models: [...FALLBACK_MODELS],
                source: 'fallback',
                fetchedAt: now,
                warning: 'Using offline fallback catalog (upstream cooldown active)',
            };
        }

        const existing = this.inflight.get(cacheKey);
        if (existing) {
            return existing;
        }

        const generation = this.cacheGeneration;
        const promise = this.fetchFresh(cacheKey, url, generation).finally(() => {
            if (this.inflight.get(cacheKey) === promise) {
                this.inflight.delete(cacheKey);
            }
        });
        this.inflight.set(cacheKey, promise);
        return promise;
    }

    private async fetchFresh(
        cacheKey: string,
        url: string,
        generation: number
    ): Promise<CatalogLoadResult> {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10_000);
        try {
            const resp = await this.fetchImpl(url, {
                method: 'GET',
                headers: { Accept: 'application/json' },
                signal: controller.signal,
            });
            if (!resp.ok) {
                await resp.body?.cancel().catch(() => undefined);
                throw new Error(`HTTP ${resp.status}`);
            }
            const data: unknown = await resp.json();
            const normalized = normalizeCatalogPayload(data);
            if (normalized.length === 0) {
                throw new Error('Catalog returned zero text models');
            }
            const fetchedAt = Date.now();
            if (this.cacheGeneration === generation) {
                this.cache = { key: cacheKey, models: normalized, fetchedAt };
                this.cooldownUntil.delete(cacheKey);
            }
            return { models: normalized, source: 'live', fetchedAt };
        } catch (err) {
            const warning = err instanceof Error ? err.message : String(err);
            if (this.cacheGeneration === generation) {
                this.cooldownUntil.set(cacheKey, Date.now() + CatalogService.FAILURE_COOLDOWN_MS);
            }
            if (this.cache && this.cache.key === cacheKey) {
                return {
                    models: this.cache.models,
                    source: 'cache',
                    fetchedAt: this.cache.fetchedAt,
                    warning: `Using cached catalog (${warning})`,
                };
            }
            return {
                models: [...FALLBACK_MODELS],
                source: 'fallback',
                fetchedAt: Date.now(),
                warning: `Using offline fallback catalog (${warning})`,
            };
        } finally {
            clearTimeout(timer);
        }
    }
}
