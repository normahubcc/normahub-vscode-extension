'use strict';
// Unit tests for the extracted pure logic. They run under `node --test` and do
// NOT require VS Code: the modules under dist/lib are plain Node modules.
// Run via `pnpm test` (compiles src/lib -> .test-dist, then executes these).

const test = require('node:test');
const assert = require('node:assert');

const config = require('../.test-dist/lib/config.js');
const http = require('../.test-dist/lib/http.js');
const { createSseParser } = require('../.test-dist/lib/sse.js');
const scaffold = require('../.test-dist/lib/scaffold.js');

// ---------------------------------------------------------------------------
// config.ts
// ---------------------------------------------------------------------------

test('buildChatCompletionsUrl does not double the slash when baseUrl has a trailing slash', () => {
    assert.strictEqual(
        config.buildChatCompletionsUrl('https://api.normahub.cc/v1/'),
        'https://api.normahub.cc/v1/chat/completions'
    );
});

test('buildChatCompletionsUrl falls back to the default endpoint', () => {
    assert.strictEqual(
        config.buildChatCompletionsUrl(''),
        'https://api.normahub.cc/v1/chat/completions'
    );
});

test('buildModelsUrl targets /models on the configured base URL', () => {
    assert.strictEqual(config.buildModelsUrl('https://proxy.local/v1/'), 'https://proxy.local/v1/models');
});

test('resolveApiKey prefers SecretStorage over the environment', () => {
    assert.strictEqual(
        config.resolveApiKey({ secret: ' secret-key ', env: { NORMAHUB_API_KEY: 'env-key' } }),
        'secret-key'
    );
});

test('resolveApiKey uses NORMAHUB_API_KEY when no secret is stored', () => {
    assert.strictEqual(config.resolveApiKey({ secret: '   ', env: { NORMAHUB_API_KEY: 'env-key' } }), 'env-key');
});

test('resolveApiKey does NOT forward a generic OPENAI_API_KEY to the gateway', () => {
    assert.strictEqual(config.resolveApiKey({ secret: '', env: { OPENAI_API_KEY: 'sk-openai-secret' } }), '');
});

test('maskApiKey fully redacts short keys instead of echoing them back', () => {
    assert.strictEqual(config.maskApiKey('short'), '••••');
    assert.strictEqual(config.maskApiKey('nr_hub_1234'), '••••');
    assert.ok(!config.maskApiKey('nr_hub_1234').includes('1234'));
});

test('maskApiKey masks long keys without exposing the middle', () => {
    const masked = config.maskApiKey('nr_hub_ABCDEFGHIJKLMNOP');
    assert.strictEqual(masked, 'nr_hub_A...MNOP');
    assert.ok(!masked.includes('BCDEFGHIJKLM'));
});

test('maskApiKey reports a missing key', () => {
    assert.strictEqual(config.maskApiKey(''), 'Ключ не задан');
});

// ---------------------------------------------------------------------------
// http.ts
// ---------------------------------------------------------------------------

test('isSuccessStatus accepts 2xx and rejects everything else', () => {
    assert.strictEqual(http.isSuccessStatus(200), true);
    assert.strictEqual(http.isSuccessStatus(204), true);
    assert.strictEqual(http.isSuccessStatus(404), false);
    assert.strictEqual(http.isSuccessStatus(500), false);
    assert.strictEqual(http.isSuccessStatus(undefined), false);
});

test('classifyPing reports a non-2xx response as a failure (no more false "available")', () => {
    const outcome = http.classifyPing({ statusCode: 404, latencyMs: 12 });
    assert.strictEqual(outcome.ok, false);
    assert.match(outcome.message, /HTTP 404/);
});

test('classifyPing reports a successful 200 with the latency', () => {
    const outcome = http.classifyPing({ statusCode: 200, latencyMs: 42 });
    assert.strictEqual(outcome.ok, true);
    assert.match(outcome.message, /42 мс/);
});

test('classifyPing surfaces network errors', () => {
    const outcome = http.classifyPing({ error: 'ECONNREFUSED' });
    assert.strictEqual(outcome.ok, false);
    assert.match(outcome.message, /ECONNREFUSED/);
});

test('parseHttpError extracts a JSON error message', () => {
    const msg = http.parseHttpError(401, '{"error":{"message":"Invalid API key"}}');
    assert.strictEqual(msg, 'HTTP 401: Invalid API key');
});

test('parseHttpError falls back to the raw body and truncates very long bodies', () => {
    assert.strictEqual(http.parseHttpError(500, 'boom'), 'HTTP 500: boom');
    const long = http.parseHttpError(500, 'x'.repeat(2000));
    assert.ok(long.length < 600);
    assert.ok(long.endsWith('…'));
});

test('extractCompletionText returns the assistant content or a placeholder', () => {
    assert.strictEqual(
        http.extractCompletionText({ choices: [{ message: { content: 'hi' } }] }),
        'hi'
    );
    assert.strictEqual(http.extractCompletionText({ choices: [] }), 'Ответ пуст');
});

// ---------------------------------------------------------------------------
// sse.ts  (core streaming defect: frames split across TCP chunks)
// ---------------------------------------------------------------------------

test('SSE parser keeps a token whose JSON frame is split across two chunks', () => {
    const tokens = [];
    const parser = createSseParser((t) => tokens.push(t));
    parser.push('data: {"choices":[{"delta":{"content":"Hello"');
    parser.push('}}]}\n');
    assert.deepStrictEqual(tokens, ['Hello']);
});

test('SSE parser handles several events delivered in one chunk', () => {
    const tokens = [];
    const parser = createSseParser((t) => tokens.push(t));
    parser.push('data: {"choices":[{"delta":{"content":"a"}}]}\n\n' +
                'data: {"choices":[{"delta":{"content":"b"}}]}\n\n');
    assert.deepStrictEqual(tokens, ['a', 'b']);
});

test('SSE parser accepts "data:" without a space and ignores [DONE]', () => {
    const tokens = [];
    const parser = createSseParser((t) => tokens.push(t));
    parser.push('data:{"choices":[{"delta":{"content":"X"}}]}\n');
    parser.push('data: [DONE]\n');
    assert.deepStrictEqual(tokens, ['X']);
});

test('SSE parser flushes a final line that has no trailing newline', () => {
    const tokens = [];
    const parser = createSseParser((t) => tokens.push(t));
    parser.push('data: {"choices":[{"delta":{"content":"tail"}}]}');
    parser.flush();
    assert.deepStrictEqual(tokens, ['tail']);
});

test('SSE parser ignores malformed JSON without throwing', () => {
    const tokens = [];
    const parser = createSseParser((t) => tokens.push(t));
    assert.doesNotThrow(() => parser.push('data: {not json}\n'));
    assert.deepStrictEqual(tokens, []);
});

// ---------------------------------------------------------------------------
// scaffold.ts  (security defect: real API key written into project files)
// ---------------------------------------------------------------------------

test('buildProjectFiles never embeds a real API key in generated files', () => {
    const files = scaffold.buildProjectFiles({
        baseUrl: 'https://api.normahub.cc/v1',
        model: 'claude-sonnet-5-5',
        fastModel: 'deepseek-v4.1-flash',
        // Even if a caller passes a secret, it must not be written out.
        apiKey: 'nr_hub_SUPERSECRET123'
    });
    const joined = files.map((f) => f.content).join('\n');
    assert.ok(!joined.includes('nr_hub_SUPERSECRET123'), 'real key must never be embedded');
    assert.ok(joined.includes(scaffold.API_KEY_PLACEHOLDER), 'placeholder must be present');
});

test('buildProjectFiles emits all seven expected files', () => {
    const files = scaffold.buildProjectFiles({});
    const paths = files.map((f) => f.path).sort();
    assert.deepStrictEqual(paths, [
        '.aider.conf.yml',
        '.clinerules',
        '.cursor/rules/normahub.mdc',
        '.cursorrules',
        '.env.normahub.example',
        '.windsurfrules',
        'cline_custom_modes.json'
    ]);
});

test('buildProjectFiles uses the configured base URL and models', () => {
    const files = scaffold.buildProjectFiles({
        baseUrl: 'https://proxy.local/v1',
        model: 'gpt-6-astra',
        fastModel: 'deepseek-v4.1-flash'
    });
    const cursor = files.find((f) => f.path === '.cursorrules').content;
    assert.ok(cursor.includes('https://proxy.local/v1'));
    assert.ok(cursor.includes('gpt-6-astra'));
});

test('buildProjectFiles falls back to defaults when fields are empty', () => {
    const files = scaffold.buildProjectFiles({ baseUrl: '   ', model: '', fastModel: '' });
    const cursor = files.find((f) => f.path === '.cursorrules').content;
    assert.ok(cursor.includes(config.DEFAULT_BASE_URL));
    assert.ok(cursor.includes(config.DEFAULT_MODEL));
    assert.ok(cursor.includes(config.DEFAULT_FAST_MODEL));
});

test('cline_custom_modes.json is valid JSON', () => {
    const files = scaffold.buildProjectFiles({});
    const cline = files.find((f) => f.path === 'cline_custom_modes.json').content;
    assert.doesNotThrow(() => JSON.parse(cline));
});
