// Incremental Server-Sent Events (SSE) parser for the streaming playground.
//
// The original code split each `data` chunk on '\n' and parsed each line
// immediately. A single SSE frame can be split across TCP chunks, so the JSON
// line was cut in half, JSON.parse threw and the token was silently dropped.
// This parser buffers across chunk boundaries and only emits complete lines.

export interface SseParser {
    /** Feed raw text from a network chunk. */
    push(chunk: string): void;
    /** Flush any buffered trailing line (call when the response ends). */
    flush(): void;
}

function safeJsonParse(payload: string): any | undefined {
    try {
        return JSON.parse(payload);
    } catch {
        return undefined;
    }
}

export function createSseParser(onDelta: (text: string) => void): SseParser {
    let buffer = '';

    const handleLine = (line: string): void => {
        const trimmed = line.trim();
        if (!trimmed) {
            return;
        }
        if (!trimmed.startsWith('data:')) {
            return;
        }
        // Support both "data: {...}" and "data:{...}".
        const payload = trimmed.slice('data:'.length).trimStart();
        if (!payload || payload === '[DONE]') {
            return;
        }
        const parsed = safeJsonParse(payload);
        if (!parsed) {
            return;
        }
        const delta = parsed.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta.length > 0) {
            onDelta(delta);
        }
    };

    return {
        push(chunk: string): void {
            buffer += chunk;
            let newlineIndex = buffer.indexOf('\n');
            while (newlineIndex !== -1) {
                const line = buffer.slice(0, newlineIndex).replace(/\r$/, '');
                buffer = buffer.slice(newlineIndex + 1);
                handleLine(line);
                newlineIndex = buffer.indexOf('\n');
            }
        },
        flush(): void {
            if (buffer.trim()) {
                handleLine(buffer);
            }
            buffer = '';
        }
    };
}
