const assert = require('node:assert/strict');
const test = require('node:test');

const config = require('../.test-dist/core/config.js');
const { CatalogService, normalizeCatalogPayload, FALLBACK_MODELS } = require('../.test-dist/core/catalog.js');
const { createSseFrameParser } = require('../.test-dist/core/sse.js');
const { buildIntegrationFiles, buildIdeGuideMarkdown } = require('../.test-dist/core/integrations.js');
const { buildWebviewShellHtml } = require('../.test-dist/core/webviewHtml.js');

test('validateBaseUrl enforces HTTPS except loopback and blocks XSS fragments/credentials/metadata', () => {
    const def = config.validateBaseUrl('');
    assert.equal(def.ok, true);
    assert.equal(def.url, 'https://api.normahub.cc/v1');
    assert.equal(def.anthropicBaseUrl, 'https://api.normahub.cc');
    assert.equal(def.isCustomHost, false);

    const slash = config.validateBaseUrl('https://api.normahub.cc/v1///');
    assert.equal(slash.ok, true);
    assert.equal(slash.url, 'https://api.normahub.cc/v1');

    const localHttp = config.validateBaseUrl('http://127.0.0.1:8080/v1');
    assert.equal(localHttp.ok, true);
    assert.equal(localHttp.anthropicBaseUrl, 'http://127.0.0.1:8080');
    assert.equal(localHttp.isCustomHost, true);

    assert.equal(config.validateBaseUrl('http://api.normahub.cc/v1').ok, false);
    assert.equal(config.validateBaseUrl('https://169.254.169.254/latest').ok, false);
    assert.equal(config.validateBaseUrl('https://user:pass@api.normahub.cc/v1').ok, false);
    assert.equal(
        config.validateBaseUrl('https://evil.tld/v1#<img src=x onerror=alert(1)>').ok,
        false
    );
    assert.equal(config.validateBaseUrl('not-a-url').ok, false);
});

test('resolveApiKey prioritizes SecretStorage over NORMAHUB_API_KEY and ignores OPENAI_API_KEY', () => {
    assert.deepEqual(
        config.resolveApiKey({
            secret: '  nr_hub_sec  ',
            env: { NORMAHUB_API_KEY: 'nr_hub_env', OPENAI_API_KEY: 'sk-openai' },
        }),
        { key: 'nr_hub_sec', source: 'secretStorage' }
    );
    assert.deepEqual(
        config.resolveApiKey({
            secret: '',
            env: { NORMAHUB_API_KEY: 'nr_hub_env', OPENAI_API_KEY: 'sk-openai' },
        }),
        { key: 'nr_hub_env', source: 'env' }
    );
    assert.deepEqual(
        config.resolveApiKey({
            secret: '',
            env: { OPENAI_API_KEY: 'sk-openai-third-party' },
        }),
        { key: '', source: 'none' }
    );
});

test('validateApiKey and maskApiKey protect credentials', () => {
    assert.equal(config.validateApiKey('nr_hub_1234567890').ok, true);
    assert.equal(config.validateApiKey('').ok, false);
    assert.equal(config.validateApiKey('bad key\nheader').ok, false);
    assert.equal(config.maskApiKey(''), 'Not configured');
    assert.equal(config.maskApiKey('short_1234'), '••••');
    assert.equal(config.maskApiKey('nr_hub_abcdef123456'), 'nr_hub_a...3456');
});

test('normalizeCatalogPayload handles claude-opus-5-5, /v1/video singular, 0E-10, and null vendor', () => {
    const models = normalizeCatalogPayload({
        models: [
            {
                id: 'claude-opus-5-5',
                display_name: 'Claude Opus 5.5',
                endpoints: ['/v1/messages'],
                capabilities: { openai: true, tools: true, reasoning: true, vision: false },
                context_window: 1000000,
                max_output_tokens: 128000,
                pricing: { input_price_per_million: '0.40', output_price_per_million: '2.00' },
            },
            {
                id: 'gemini-4-carbon',
                display_name: 'Gemini 4 Carbon',
                provider_display_name: null,
                owned_by: 'normahub',
                endpoints: ['/v1/responses', '/v1/chat/completions'],
                pricing: { input_price_per_million: '0E-10', image_price: '0E-10' },
            },
            {
                id: 'grok-imagine-image',
                endpoints: ['/v1/chat/completions', '/v1/images/generations', '/v1/video'],
                pricing: { image_price: '0.03' },
            },
            {
                id: 'grok-imagine-video',
                endpoints: ['/v1/chat/completions', '/v1/videos'],
                pricing: { video_price_720p_per_sec: '0.05' },
            },
        ],
    });

    assert.equal(models.length, 2);
    assert.equal(models[0].id, 'claude-opus-5-5');
    assert.equal(models[0].protocol, 'anthropic-messages');
    assert.equal(models[1].id, 'gemini-4-carbon');
    assert.equal(models[1].vendor, 'Google');
    assert.equal(models[1].inputPricePerMillion, null);
    assert.equal(models[1].protocol, 'openai-responses');
});

test('CatalogService falls back cleanly on network errors and uses non-deprecated default models', async () => {
    const svc = new CatalogService(async () => {
        throw new Error('offline');
    });
    const res = await svc.load('https://api.normahub.cc');
    assert.equal(res.source, 'fallback');
    assert.ok(res.models.length >= 5);
    assert.ok(res.models.some((m) => m.id === config.DEFAULT_FAST_MODEL));
    assert.ok(FALLBACK_MODELS.every((m) => m.id !== 'deepseek-v4.1-flash'));
});

test('createSseFrameParser handles chunk splits, CRLF, multi-line data, events, and buffer limits', () => {
    const frames = [];
    const parser = createSseFrameParser((frame) => frames.push(frame), { maxBufferBytes: 1024 });

    parser.push('event: content_block_delta\r\n');
    parser.push('data: {"a":1}\r\n');
    parser.push('data: {"b":2}\r\n\r\n');
    parser.push(': keepalive comment\n\n');
    parser.push('data: {"part":');
    parser.push('"ok"}\n\n');
    parser.push('data: [DONE]\n\n');
    parser.flush();

    assert.equal(frames.length, 3);
    assert.deepEqual(frames[0], {
        event: 'content_block_delta',
        data: '{"a":1}\n{"b":2}',
    });
    assert.deepEqual(frames[1], { event: 'message', data: '{"part":"ok"}' });
    assert.deepEqual(frames[2], { event: 'message', data: '[DONE]' });

    const bounded = createSseFrameParser(() => {}, { maxBufferBytes: 16 });
    assert.throws(() => bounded.push('x'.repeat(32)), /maximum limit/i);
});

test('buildWebviewShellHtml enforces strict CSP and has zero user-controlled interpolation', () => {
    const html = buildWebviewShellHtml({
        cspSource: 'vscode-webview://unit-test',
        nonce: 'abc123nonce',
        scriptUri: 'vscode-webview://unit-test/media/webview.js',
        styleUri: 'vscode-webview://unit-test/media/webview.css',
    });
    assert.match(html, /Content-Security-Policy/);
    assert.match(html, /default-src 'none'/);
    assert.match(html, /script-src 'nonce-abc123nonce'/);
    assert.match(html, /<title>Norma AI Gateway<\/title>/);
    assert.ok(!html.includes('onerror='));
    assert.ok(!html.includes('https://api.normahub.cc'));
    for (const reqId of ['panel-overview', 'panel-models', 'panel-playground', 'panel-tools', 'onboardingCard', 'modelSearchInput', 'copyEndpointBtn']) {
        assert.ok(html.includes(`id="${reqId}"`), `Missing expected DOM id ${reqId}`);
    }
});

test('buildIntegrationFiles generates verified 2026 configs without plaintext secrets or bogus rules files', () => {
    const specs = buildIntegrationFiles({
        baseUrl: 'https://api.normahub.cc/v1',
        defaultModel: 'claude-sonnet-5-5',
        fastModel: 'deepseek-v4.1-flash-1017',
    });
    const paths = specs.map((s) => s.relativePath);
    assert.ok(!paths.includes('.cursorrules'));
    assert.ok(!paths.includes('.windsurfrules'));
    assert.ok(!paths.includes('.clinerules'));
    assert.ok(!paths.includes('cline_custom_modes.json'));

    const claude = JSON.parse(specs.find((s) => s.id === 'claude-code').content);
    assert.equal(claude.env.ANTHROPIC_BASE_URL, 'https://api.normahub.cc');
    assert.equal(claude.env.ANTHROPIC_DEFAULT_HAIKU_MODEL, 'claude-fable-5');

    const codex = specs.find((s) => s.id === 'codex').content;
    assert.match(codex, /wire_api = "responses"/);
    assert.match(codex, /env_key = "NORMAHUB_API_KEY"/);

    const cont = specs.find((s) => s.id === 'continue').content;
    assert.match(cont, /\$\{\{ secrets\.NORMAHUB_API_KEY \}\}/);

    const guide = buildIdeGuideMarkdown({ baseUrl: 'https://api.normahub.cc/v1' });
    assert.match(guide, /claude-opus-5-5/);
});
