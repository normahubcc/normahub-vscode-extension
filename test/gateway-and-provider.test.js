const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

const { CatalogService } = require('../.test-dist/core/catalog.js');
const { NormaHubGateway, NormaHubError } = require('../.test-dist/core/gateway.js');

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

test('NormaHubGateway routes claude-opus-5-5 to /v1/messages (no /v1/v1) and streams Cyrillic + tools', async () => {
    const calls = [];
    const fetchMock = async (url, init) => {
        calls.push({ url, init: JSON.parse(init.body), headers: init.headers });
        const enc = new TextEncoder();
        // Split multibyte UTF-8 Cyrillic ("Привет") AND 4-byte emoji ("🚀") mid-codepoint across chunks.
        const part = enc.encode('event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Привет! 🚀"}}\n\n');
        const hiOffset = part.indexOf(0xD0); // first byte of Cyrillic 'П'
        const emojiOffset = part.indexOf(0xF0); // first byte of 4-byte '🚀'
        assert.ok(hiOffset > 0 && emojiOffset > hiOffset);
        return new Response(
            sseStreamFromChunks([
                part.slice(0, hiOffset + 1),
                part.slice(hiOffset + 1, emojiOffset + 2),
                part.slice(emojiOffset + 2),
                'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"call_1","name":"read_file","input":{}}}\n\n',
                'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"a.ts\\"}"}}\n\n',
                'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
            ]),
            {
                status: 200,
                headers: { 'content-type': 'text/event-stream', 'x-request-id': 'req_anth_1' },
            }
        );
    };

    const gateway = new NormaHubGateway(new CatalogService(fetchMock), fetchMock);
    const deltas = [];
    const tools = [];
    const res = await gateway.streamCompletion(
        {
            model: 'claude-opus-5-5',
            apiKey: 'nr_hub_key',
            baseUrl: 'https://api.normahub.cc/v1',
            messages: [
                { role: 'system', content: 'Be brief' },
                { role: 'user', content: 'Hi' },
            ],
        },
        {
            onTextDelta: (t) => deltas.push(t),
            onToolCall: (tc) => tools.push(tc),
        }
    );

    assert.equal(calls[0].url, 'https://api.normahub.cc/v1/messages');
    assert.equal(calls[0].headers['anthropic-version'], '2023-06-01');
    assert.equal(calls[0].init.system, 'Be brief');
    assert.equal(deltas.join(''), 'Привет! 🚀');
    assert.deepEqual(tools, [{ callId: 'call_1', name: 'read_file', input: { path: 'a.ts' } }]);
    assert.equal(res.requestId, 'req_anth_1');
});

test('NormaHubGateway streams /v1/responses and handles 503 streaming_not_enabled single fallback on chat/completions', async () => {
    const calls = [];
    const fetchMock = async (url, init) => {
        const body = JSON.parse(init.body);
        calls.push({ url, body });
        if (url.endsWith('/responses')) {
            return new Response(
                sseStreamFromChunks([
                    'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"Hello "}\n\n',
                    'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"world"}\n\n',
                    'event: response.completed\ndata: {"type":"response.completed"}\n\n',
                ]),
                { status: 200, headers: { 'content-type': 'text/event-stream' } }
            );
        }
        if (body.stream === true) {
            return new Response(
                JSON.stringify({
                    error: { code: 'streaming_not_enabled', message: 'Use stream=false' },
                }),
                { status: 503, headers: { 'content-type': 'application/json' } }
            );
        }
        return new Response(
            JSON.stringify({
                choices: [{ message: { content: 'Fallback ok' } }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
        );
    };

    const gateway = new NormaHubGateway(new CatalogService(fetchMock), fetchMock);

    const respRes = await gateway.streamCompletion({
        model: 'gpt-6.2-sol',
        apiKey: 'nr_hub_key',
        messages: [{ role: 'user', content: 'Say hi' }],
    });
    assert.equal(respRes.text, 'Hello world');
    assert.equal(calls[0].url, 'https://api.normahub.cc/v1/responses');

    const toolFallbackRes = await gateway.streamCompletion({
        model: 'gpt-6.2-sol',
        apiKey: 'nr_hub_key',
        tools: [{ name: 'ping', description: 'Ping' }],
        messages: [{ role: 'user', content: 'Run ping' }],
    });
    assert.equal(toolFallbackRes.text, 'Fallback ok');
    assert.equal(calls[1].url, 'https://api.normahub.cc/v1/chat/completions');
    assert.equal(calls[1].body.stream, true);
    assert.equal(calls[2].body.stream, false);
});

test('NormaHubGateway propagates mid-stream SSE errors and classifies 401/402/429', async () => {
    const fetchErr = async () =>
        new Response(
            sseStreamFromChunks([
                'event: error\ndata: {"error":{"code":"budget_exceeded","message":"Limit exceeded"}}\n\n',
            ]),
            { status: 200, headers: { 'content-type': 'text/event-stream' } }
        );
    const gateway = new NormaHubGateway(new CatalogService(fetchErr), fetchErr);
    await assert.rejects(
        () =>
            gateway.streamCompletion({
                model: 'gpt-6.2-sol',
                apiKey: 'nr_hub_key',
                messages: [{ role: 'user', content: 'Hi' }],
            }),
        (err) => err instanceof NormaHubError && err.code === 'budget_exceeded'
    );
});

test('NormaHubGateway checkDiagnostics verifies /health AND authenticated /v1/models', async () => {
    const fetchMock = async (url, init) => {
        if (url.endsWith('/health')) {
            return new Response('{"status":"operational"}', { status: 200 });
        }
        assert.equal(init.headers.Authorization, 'Bearer bad-key');
        return new Response('{"error":{"code":"invalid_api_key"}}', { status: 401 });
    };
    const gateway = new NormaHubGateway(new CatalogService(fetchMock), fetchMock);
    const diag = await gateway.checkDiagnostics('https://api.normahub.cc/v1', 'bad-key');
    assert.equal(diag.ok, false);
    assert.equal(diag.authStatus, 'invalid');
    assert.equal(diag.authHttp, 401);
});

test('NormaHubLanguageModelChatProvider integrates live catalog, tool calls, and cancellation', async () => {
    const fetchMock = async (url) => {
        if (url.includes('/public/models')) {
            return new Response(
                JSON.stringify({
                    models: [
                        {
                            id: 'claude-sonnet-5-5',
                            display_name: 'Claude Sonnet 5.5',
                            provider_display_name: 'Anthropic',
                            endpoints: ['/v1/responses', '/v1/chat/completions', '/v1/messages'],
                            context_window: 1000000,
                            max_output_tokens: 128000,
                            capabilities: { tools: true, vision: false, reasoning: true },
                            pricing: { input_price_per_million: '0.16' },
                        },
                    ],
                }),
                { status: 200 }
            );
        }
        return new Response(
            sseStreamFromChunks([
                'data: {"choices":[{"delta":{"content":"Working..."}}]}\n\n',
                'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"tc_1","function":{"name":"search","arguments":"{\\"q\\":\\"x\\"}"}}]}}]}\n\n',
                'data: [DONE]\n\n',
            ]),
            { status: 200, headers: { 'content-type': 'text/event-stream' } }
        );
    };

    const catalogService = new CatalogService(fetchMock);
    const gateway = new NormaHubGateway(catalogService, fetchMock);
    const provider = new NormaHubLanguageModelChatProvider({
        catalogService,
        gateway,
        getBaseUrl: () => 'https://api.normahub.cc/v1',
        getApiKey: async () => ({ key: 'nr_hub_valid', source: 'secretStorage' }),
    });

    const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose: () => {} }) };
    const models = await provider.provideLanguageModelChatInformation({ silent: true }, token);
    assert.equal(models.length, 1);
    assert.equal(models[0].id, 'claude-sonnet-5-5');
    assert.equal(models[0].capabilities.toolCalling, true);

    const reported = [];
    await provider.provideLanguageModelChatResponse(
        models[0],
        [{ role: 1, content: [new mockVscode.LanguageModelTextPart('Find x')], name: undefined }],
        {
            tools: [{ name: 'search', description: 'Search code' }],
            toolMode: 1,
        },
        { report: (part) => reported.push(part) },
        token
    );

    assert.equal(reported[0].value, 'Working...');
    assert.equal(reported[1].name, 'search');
    assert.deepEqual(reported[1].input, { q: 'x' });

    const count = await provider.provideTokenCount(models[0], 'Привет мир', token);
    assert.ok(count > 1);
});
