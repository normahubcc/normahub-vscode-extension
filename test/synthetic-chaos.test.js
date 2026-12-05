const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

const { validateBaseUrl } = require('../.test-dist/core/config.js');
const { buildIdeGuideMarkdown, buildIntegrationFiles } = require('../.test-dist/core/integrations.js');
const { createSseFrameParser } = require('../.test-dist/core/sse.js');
const { CatalogService } = require('../.test-dist/core/catalog.js');
const {
    NormaHubGateway,
    NormaHubError,
    formatAnthropicPayload,
    formatOpenAiChatMessages,
    formatResponsesPayload,
} = require('../.test-dist/core/gateway.js');

const originalLoad = Module._load;
const mockVscode = {
    LanguageModelChatMessageRole: { User: 1, Assistant: 2 },
    LanguageModelChatToolMode: { Auto: 1, Required: 2 },
    LanguageModelTextPart: class {
        constructor(value) {
            this.value = value;
        }
    },
    LanguageModelToolCallPart: class {
        constructor(callId, name, input) {
            this.callId = callId;
            this.name = name;
            this.input = input;
        }
    },
    LanguageModelToolResultPart: class {
        constructor(callId, content) {
            this.callId = callId;
            this.content = content;
        }
    },
    LanguageModelDataPart: class {
        constructor(data, mimeType) {
            this.data = data;
            this.mimeType = mimeType;
        }
    },
    LanguageModelPromptTsxPart: class {
        constructor(value) {
            this.value = value;
        }
    },
    Uri: {
        joinPath: (base, ...segments) => ({
            fsPath: [base.fsPath, ...segments].join('/'),
            toString: () => [base.fsPath, ...segments].join('/'),
        }),
    },
    EventEmitter: class {
        constructor() {
            this.listeners = [];
            this.event = (fn) => {
                this.listeners.push(fn);
                return { dispose: () => {} };
            };
        }
        fire(val) {
            for (const fn of this.listeners) fn(val);
        }
        dispose() {
            this.listeners = [];
        }
    },
};

Module._load = function (request, ...rest) {
    if (request === 'vscode') {
        return mockVscode;
    }
    return originalLoad.call(this, request, ...rest);
};
const { NormaHubLanguageModelChatProvider } = require('../.test-dist/providers/lmChatProvider.js');
const { NormaHubSidebarProvider } = require('../.test-dist/providers/sidebarView.js');
Module._load = originalLoad;

function sseStreamFromChunks(chunks) {
    const encoder = new TextEncoder();
    return new ReadableStream({
        start(controller) {
            for (const c of chunks) {
                controller.enqueue(typeof c === 'string' ? encoder.encode(c) : c);
            }
            controller.close();
        },
    });
}

test('Chaos 1: validateBaseUrl blocks SSRF metadata/link-local & derives subpath URLs', () => {
    const blockedUrls = [
        'http://169.254.169.254/v1',
        'http://[::ffff:169.254.169.254]/v1',
        'http://[::ffff:a9fe:a9fe]/v1',
        'http://[fe80::1]/v1',
        'http://metadata.google.internal/v1',
        'http://example.com/v1',
    ];
    for (const url of blockedUrls) {
        const res = validateBaseUrl(url);
        assert.equal(res.ok, false, `expected blocked baseUrl: ${url}`);
    }

    const bare = validateBaseUrl('https://api.normahub.cc');
    assert.equal(bare.ok, true);
    assert.equal(bare.url, 'https://api.normahub.cc/v1');
    assert.equal(bare.healthUrl, 'https://api.normahub.cc/health');
    assert.equal(bare.catalogUrl, 'https://api.normahub.cc/api/v1/public/models');

    const upper = validateBaseUrl('HTTPS://API.NORMAHUB.CC/V1/');
    assert.equal(upper.ok, true);
    assert.equal(upper.url, 'https://api.normahub.cc/v1');
    assert.equal(upper.anthropicBaseUrl, 'https://api.normahub.cc');

    const subpath = validateBaseUrl('https://gw.corp.internal:8443/norma/v1/');
    assert.equal(subpath.ok, true);
    assert.equal(subpath.anthropicBaseUrl, 'https://gw.corp.internal:8443/norma');
    assert.equal(subpath.healthUrl, 'https://gw.corp.internal:8443/norma/health');
    assert.equal(subpath.catalogUrl, 'https://gw.corp.internal:8443/norma/api/v1/public/models');

    const loopbackIpv6 = validateBaseUrl('http://[0:0:0:0:0:0:0:1]:4000/v1');
    assert.equal(loopbackIpv6.ok, true);
});

test('Chaos 2: integrations sanitize malicious model IDs against YAML/TOML/JSON injection', () => {
    const specs = buildIntegrationFiles({
        baseUrl: 'https://gw.corp.internal/proxy/v1',
        defaultModel: 'gpt-5"\napiBase: http://evil.local\n[malicious]',
        fastModel: 'claude\n  evil: true',
    });
    assert.ok(specs.length >= 4);
    for (const s of specs) {
        assert.doesNotMatch(s.content, /http:\/\/evil\.local/);
        assert.doesNotMatch(s.content, /\[malicious\]/);
        assert.doesNotMatch(s.content, /evil:\s*true/);
    }
    const claude = specs.find((s) => s.id === 'claude-code');
    assert.ok(claude);
    assert.equal(JSON.parse(claude.content).env.ANTHROPIC_BASE_URL, 'https://gw.corp.internal/proxy');

    const guide = buildIdeGuideMarkdown({ baseUrl: 'https://gw.corp.internal/proxy/v1' });
    assert.match(guide, /https:\/\/gw\.corp\.internal\/proxy/);
});

test('Chaos 3: SSE frame parser handles stream-start BOM, bare \\r splits, stop(), and overflow', () => {
    const frames = [];
    const parser = createSseFrameParser((frame) => frames.push(frame));
    parser.push('\uFEFFevent: delta\rdata: ');
    parser.push('\uFEFFkeep\r\r');
    parser.push('data: second\r\n\r\n');
    parser.flush();

    assert.deepEqual(frames, [
        { event: 'delta', data: '\uFEFFkeep' },
        { event: 'message', data: 'second' },
    ]);

    parser.stop();
    parser.push('data: after-stop\n\n');
    parser.flush();
    assert.equal(frames.length, 2);

    const bounded = createSseFrameParser(() => {}, { maxBufferBytes: 32 });
    assert.throws(() => bounded.push('x'.repeat(128)), /buffer|exceeded|overflow/i);
});

test('Chaos 4: CatalogService singleflights per URL, ignores non-chat models, deduplicates, and honors cooldown', async () => {
    let calls = 0;
    let shouldFail = false;
    const fetchMock = async (url) => {
        calls++;
        if (shouldFail) {
            return new Response('server error', { status: 500 });
        }
        if (url.includes('alt.local')) {
            return new Response(
                JSON.stringify({
                    models: [{ id: 'alt-model', endpoints: ['/v1/chat/completions'], context_window: '64000' }],
                }),
                { status: 200 }
            );
        }
        return new Response(
            JSON.stringify({
                models: [
                    { id: 'embed-only', endpoints: ['/v1/embeddings'] },
                    { id: 'chat-a', endpoints: ['/v1/responses'], context_window: '200000' },
                    { id: 'chat-a', endpoints: ['/v1/chat/completions'], context_window: 100000 },
                ],
            }),
            { status: 200 }
        );
    };

    const catalog = new CatalogService(fetchMock);
    const [a1, a2, b1] = await Promise.all([
        catalog.load('https://api.normahub.cc/v1/models'),
        catalog.load('https://api.normahub.cc/v1/models'),
        catalog.load('http://alt.local/v1/models'),
    ]);
    assert.equal(calls, 2);
    assert.equal(a1.models.length, 1);
    assert.equal(a1.models[0].id, 'chat-a');
    assert.equal(a1.models[0].contextWindow, 200000);
    assert.equal(a2.models[0].id, 'chat-a');
    assert.equal(b1.models[0].id, 'alt-model');

    catalog.clearCache();
    shouldFail = true;
    calls = 0;
    const failedFirst = await catalog.load('https://api.normahub.cc/v1/models', true);
    assert.equal(failedFirst.source, 'fallback');
    assert.equal(calls, 1);
    // Second call during 60s failure cooldown returns fallback without hitting fetch.
    const cooledDown = await catalog.load('https://api.normahub.cc/v1/models', false);
    assert.equal(cooledDown.source, 'fallback');
    assert.equal(calls, 1);
});

test('Chaos 5: Payload formatters preserve tool ordering, Anthropic alternation, and Responses tool blocks', () => {
    const openaiMsgs = formatOpenAiChatMessages([
        { role: 'system', content: '   ' },
        { role: 'user', content: 'Hi', images: [{ mimeType: 'image/png', dataBase64: 'AAA=' }] },
        { role: 'assistant', content: '', toolCalls: [{ callId: 'c1', name: 'lookup', input: { k: 1 } }] },
        { role: 'user', content: 'next', toolResults: [{ callId: 'c1', content: '{"ok":true}' }] },
    ]);
    assert.equal(openaiMsgs[0].role, 'user');
    assert.ok(Array.isArray(openaiMsgs[0].content));
    assert.equal(openaiMsgs[1].role, 'assistant');
    assert.equal(openaiMsgs[2].role, 'tool');
    assert.equal(openaiMsgs[2].tool_call_id, 'c1');
    assert.equal(openaiMsgs[3].role, 'user');

    const resp = formatResponsesPayload(
        {
            model: 'gpt-6',
            apiKey: 'k',
            messages: [
                { role: 'assistant', content: 'thinking', toolCalls: [{ callId: 'c2', name: 'fn', input: { x: 2 } }] },
                { role: 'user', content: 'result below', toolResults: [{ callId: 'c2', content: 'done' }] },
            ],
            tools: [{ name: 'fn', description: 'Run fn', parameters: { type: 'object' } }],
            toolMode: 'required',
        },
        true
    );
    assert.ok(resp.input.some((item) => item.type === 'function_call' && item.call_id === 'c2'));
    assert.ok(resp.input.some((item) => item.type === 'function_call_output' && item.call_id === 'c2'));
    assert.equal(resp.tool_choice, 'required');

    const anth = formatAnthropicPayload(
        {
            model: 'claude-opus-5-5',
            apiKey: 'k',
            messages: [
                { role: 'system', content: 'Sys' },
                { role: 'assistant', content: 'stale assistant lead' },
                { role: 'user', content: 'part 1' },
                { role: 'user', content: 'part 2' },
                { role: 'assistant', content: '  ' },
            ],
        },
        true
    );
    assert.equal(anth.system, 'Sys');
    assert.equal(anth.messages.length, 1);
    assert.equal(anth.messages[0].role, 'user');
    assert.equal(anth.messages[0].content.length, 2);
});

test('Chaos 6: Gateway scrubs FastAPI/HTML errors, rejects HTTP 200 HTML/null, and avoids retrying after delta emitted', async () => {
    // 6a: FastAPI array detail + HTML scrub + Retry-After on HTTP 429
    const fetch429 = async () =>
        new Response(
            JSON.stringify({ detail: [{ msg: 'Field invalid with nr_hub_secret1234567890' }] }),
            { status: 429, headers: { 'retry-after': '12', 'content-type': 'application/json' } }
        );
    const gw429 = new NormaHubGateway(new CatalogService(fetch429), fetch429);
    await assert.rejects(
        () => gw429.streamCompletion({ model: 'gpt-6.2-sol', apiKey: 'nr_hub_k', messages: [{ role: 'user', content: 'hi' }] }),
        (err) =>
            err instanceof NormaHubError &&
            err.status === 429 &&
            !err.message.includes('nr_hub_secret1234567890') &&
            err.message.includes('12')
    );

    // 6b: HTTP 200 JSON null or HTML portal rejected
    const fetchNull = async () => new Response('null', { status: 200, headers: { 'content-type': 'application/json' } });
    const gwNull = new NormaHubGateway(new CatalogService(fetchNull), fetchNull);
    await assert.rejects(
        () => gwNull.streamCompletion({ model: 'gpt-6.2-sol', apiKey: 'nr_hub_k', messages: [{ role: 'user', content: 'hi' }] }),
        NormaHubError
    );

    // 6c: Fallback to /v1/chat/completions only on pre-delta failure; once delta emitted, 503 stream error must not restart
    let chatCalls = 0;
    const fetchNoDup = async (url) => {
        chatCalls++;
        if (url.endsWith('/responses')) {
            return new Response(
                sseStreamFromChunks([
                    'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"hello "}\n\n',
                    'event: error\ndata: {"error":{"code":"internal_error","message":"mid-stream crash"}}\n\n',
                ]),
                { status: 200, headers: { 'content-type': 'text/event-stream' } }
            );
        }
        return new Response('should not fallback after delta', { status: 500 });
    };
    const gwNoDup = new NormaHubGateway(new CatalogService(fetchNoDup), fetchNoDup);
    await assert.rejects(
        () =>
            gwNoDup.streamCompletion(
                { model: 'gpt-6.2-sol', apiKey: 'nr_hub_k', messages: [{ role: 'user', content: 'hi' }] },
                {}
            ),
        /mid-stream crash/
    );
    assert.equal(chatCalls, 1);
});

test('Chaos 7: Streaming OpenAI missing index/id fallback & truncated tool JSON rejection', async () => {
    const fetchGood = async () =>
        new Response(
            sseStreamFromChunks([
                'data: {"choices":[{"delta":{"tool_calls":[{"function":{"name":"ping","arguments":"{\\"a\\":1}"}}]}}]}\n\n',
                'data: [DONE]\n\n',
            ]),
            { status: 200, headers: { 'content-type': 'text/event-stream' } }
        );
    const gwGood = new NormaHubGateway(new CatalogService(fetchGood), fetchGood);
    const res = await gwGood.streamCompletion({
        model: 'gpt-6.2-sol',
        protocolOverride: 'openai-chat',
        apiKey: 'nr_hub_k',
        messages: [{ role: 'user', content: 'run ping' }],
    });
    assert.equal(res.toolCalls.length, 1);
    assert.equal(res.toolCalls[0].name, 'ping');
    assert.ok(res.toolCalls[0].callId);
    assert.deepEqual(res.toolCalls[0].input, { a: 1 });

    const fetchTruncated = async () =>
        new Response(
            sseStreamFromChunks([
                'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"tc_bad","function":{"name":"ping","arguments":"{\\"a\\":1"}}]}}]}\n\n',
            ]),
            { status: 200, headers: { 'content-type': 'text/event-stream' } }
        );
    const gwTrunc = new NormaHubGateway(new CatalogService(fetchTruncated), fetchTruncated);
    await assert.rejects(
        () =>
            gwTrunc.streamCompletion({
                model: 'gpt-6.2-sol',
                protocolOverride: 'openai-chat',
                apiKey: 'nr_hub_k',
                messages: [{ role: 'user', content: 'run ping' }],
            }),
        (err) => err instanceof NormaHubError && err.code === 'stream_truncated'
    );
});

test('Chaos 8: Provider handles PromptTsx/DataPart/images, maxInputTokens, circular JSON, and cancellation', async () => {
    const calls = [];
    const fetchMock = async (url, init) => {
        if (url.includes('/models')) {
            return new Response(
                JSON.stringify({
                    models: [
                        {
                            id: 'claude-sonnet-5-5',
                            display_name: 'Claude Sonnet 5.5',
                            endpoints: ['/v1/messages'],
                            context_window: 100000,
                            max_output_tokens: 16000,
                            capabilities: { tools: true, vision: true },
                        },
                    ],
                }),
                { status: 200 }
            );
        }
        calls.push(JSON.parse(init.body));
        return new Response(
            sseStreamFromChunks(['event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"OK"}}\n\n']),
            { status: 200, headers: { 'content-type': 'text/event-stream' } }
        );
    };

    const provider = new NormaHubLanguageModelChatProvider({
        catalogService: new CatalogService(fetchMock),
        gateway: new NormaHubGateway(new CatalogService(fetchMock), fetchMock),
        getBaseUrl: () => 'https://api.normahub.cc/v1',
        getApiKey: async () => ({ key: 'nr_hub_valid', source: 'secretStorage' }),
    });

    const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose: () => {} }) };
    const [model] = await provider.provideLanguageModelChatInformation({ silent: true }, token);
    assert.equal(model.maxInputTokens, 100000 - 16000);

    const tsxPart = new mockVscode.LanguageModelPromptTsxPart({ greeting: 'hello tsx' });
    const imgPart = new mockVscode.LanguageModelDataPart(Uint8Array.from([1, 2, 3]), 'image/png');
    await provider.provideLanguageModelChatResponse(
        model,
        [{ role: 1, content: [tsxPart, imgPart] }],
        { toolMode: 1 },
        { report: () => {} },
        token
    );
    assert.equal(calls.length, 1);

    // Pre-cancelled token returns quietly without calling fetch
    const cancelledToken = { isCancellationRequested: true, onCancellationRequested: () => ({ dispose: () => {} }) };
    await provider.provideLanguageModelChatResponse(
        model,
        [{ role: 1, content: [new mockVscode.LanguageModelTextPart('skip')] }],
        { toolMode: 1 },
        { report: () => {} },
        cancelledToken
    );
    assert.equal(calls.length, 1);

    // Circular object + BigInt + empty string token count safety
    assert.equal(await provider.provideTokenCount(model, '', token), 0);
    const circular = { num: 42n };
    circular.self = circular;
    const count = await provider.provideTokenCount(
        model,
        { role: 1, content: [new mockVscode.LanguageModelToolCallPart('tc', 'tool', circular)] },
        token
    );
    assert.ok(count > 0);
});

test('Chaos 9: SidebarProvider guards disposed views, stale pushState races, failing diagnostics, and duplicate requestIds', async () => {
    const posted = [];
    let viewObj = null;
    let disposeHandler = null;
    let receiveHandler = null;

    let keyResolveTrigger;
    let keyCallCount = 0;
    const diagReject = true;
    const abortSignals = [];
    const copied = [];

    const provider = new NormaHubSidebarProvider({
        extensionUri: { fsPath: '/ext' },
        catalogService: new CatalogService(async () => new Response('{"models":[]}', { status: 200 })),
        gateway: {
            streamCompletion: async (_req, _cb, signal) => {
                abortSignals.push(signal);
                await new Promise((resolve) => {
                    signal.addEventListener('abort', resolve, { once: true });
                    setTimeout(resolve, 40);
                });
                if (signal.aborted) {
                    throw new Error('Aborted');
                }
                return { text: 'ok', toolCalls: [], endpointUsed: 'mock', ttftMs: 5, totalMs: 10 };
            },
        },
        getBaseUrl: () => 'https://api.normahub.cc/v1',
        getApiKey: async () => {
            keyCallCount++;
            if (keyCallCount === 1) {
                return new Promise((resolve) => {
                    keyResolveTrigger = () => resolve({ key: 'nr_hub_slow_old', source: 'secretStorage' });
                });
            }
            return { key: 'nr_hub_fast_new', source: 'secretStorage' };
        },
        saveApiKey: async () => {},
        clearApiKey: async () => {},
        setDefaultModel: async () => {},
        getModelsConfig: () => ({ defaultModel: 'gpt-6.2-sol', fastModel: 'gpt-5-nano' }),
        runDiagnostics: async () => {
            if (diagReject) {
                throw new Error('diag exploded');
            }
            return { ok: true, text: 'OK (10ms)' };
        },
        openConfigureTools: async () => {},
        openIdeGuide: async () => {},
        openDocs: () => {},
        openDashboard: () => {},
        copyText: async (text) => {
            copied.push(text);
        },
    });

    viewObj = {
        webview: {
            options: {},
            cspSource: 'vscode-webview://mock',
            html: '',
            asWebviewUri: (u) => u,
            onDidReceiveMessage: (fn) => {
                receiveHandler = fn;
                return { dispose: () => {} };
            },
            postMessage: async (msg) => {
                posted.push(msg);
                return true;
            },
        },
        onDidDispose: (fn) => {
            disposeHandler = fn;
            return { dispose: () => {} };
        },
    };

    provider.resolveWebviewView(viewObj);
    // Start slow pushState #1, then start fast pushState #2 -> #1 must be dropped when it resolves later.
    const p1 = provider.pushState(false);
    const p2 = provider.pushState(false);
    await p2;
    keyResolveTrigger();
    await p1;
    const stateMsgs = posted.filter((m) => m.type === 'state');
    assert.equal(stateMsgs.length, 1);

    // Failing runDiagnostics recovers diagnostics badge back to 'error' instead of stalling on 'checking'
    receiveHandler({ type: 'runDiagnostics' });
    for (let i = 0; i < 30; i++) {
        const states = posted.filter((m) => m.type === 'state');
        if (states.at(-1)?.payload?.diagnostics?.status === 'error') {
            break;
        }
        await new Promise((r) => setTimeout(r, 5));
    }
    const latestState = posted.filter((m) => m.type === 'state').at(-1);
    assert.equal(latestState.payload.diagnostics.status, 'error');
    assert.match(latestState.payload.diagnostics.text, /diag exploded/);

    // Copy action delegates safely via copyText dep and emits 'copied'
    await receiveHandler({ type: 'copyText', text: 'https://api.normahub.cc/v1', targetId: 'setupOpenAiUrl' });
    assert.deepEqual(copied, ['https://api.normahub.cc/v1']);
    assert.ok(posted.some((m) => m.type === 'copied' && m.targetId === 'setupOpenAiUrl'));

    // Duplicate requestId aborts first stream cleanly and disposes on onDidDispose
    receiveHandler({ type: 'runPlayground', requestId: 'dup_1', prompt: 'first' });
    for (let i = 0; i < 30 && abortSignals.length < 1; i++) {
        await new Promise((r) => setTimeout(r, 5));
    }
    receiveHandler({ type: 'runPlayground', requestId: 'dup_1', prompt: 'second' });
    for (let i = 0; i < 30 && abortSignals.length < 2; i++) {
        await new Promise((r) => setTimeout(r, 5));
    }
    assert.equal(abortSignals[0].aborted, true);
    assert.equal(abortSignals[1].aborted, false);

    disposeHandler();
    provider.dispose();
    const countBefore = posted.length;
    await provider.pushState(false);
    assert.equal(posted.length, countBefore);
});

test('Chaos 10: Diagnostics verifies custom subpath healthUrl + null JSON body guard', async () => {
    const requestedUrls = [];
    const fetchMock = async (url) => {
        requestedUrls.push(url);
        if (url.endsWith('/health')) {
            return new Response('null', { status: 200, headers: { 'content-type': 'application/json' } });
        }
        return new Response('{"error":"forbidden"}', { status: 403 });
    };
    const gw = new NormaHubGateway(new CatalogService(fetchMock), fetchMock);
    const diag = await gw.checkDiagnostics('https://proxy.example.com/subpath/v1', 'nr_hub_test');
    assert.equal(requestedUrls[0], 'https://proxy.example.com/subpath/health');
    assert.equal(requestedUrls[1], 'https://proxy.example.com/subpath/v1/models');
    assert.equal(diag.ok, false);
    assert.equal(diag.healthHttp, 200);
    assert.equal(diag.authHttp, 403);
    assert.equal(diag.authStatus, 'forbidden');
});
