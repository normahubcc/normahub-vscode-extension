export interface SseFrame {
    event: string;
    data: string;
    id?: string;
}

export interface SseFrameParserOptions {
    maxBufferBytes?: number;
}

export interface SseFrameParser {
    push(chunk: string): void;
    flush(): void;
    stop(): void;
}

const DEFAULT_MAX_BUFFER_BYTES = 2 * 1024 * 1024;

/**
 * Incremental WHATWG-compliant Server-Sent Events (SSE) parser.
 * Buffers across TCP chunks, supports LF/CRLF/bare-CR, joins multi-line `data:` with `\n`,
 * tracks `event:`/`id:`, strips BOM only at stream start, and caps incomplete line/event buffer growth.
 */
export function createSseFrameParser(
    onFrame: (frame: SseFrame) => void,
    options?: SseFrameParserOptions
): SseFrameParser {
    const maxBufferBytes = options?.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES;
    let rawBuffer = '';
    let isFirstChunk = true;
    let stopped = false;
    let currentEvent = 'message';
    let currentId: string | undefined;
    let dataLines: string[] = [];
    let currentDataBytes = 0;

    const dispatchEvent = (): void => {
        if (stopped) {
            return;
        }
        if (dataLines.length === 0 && currentEvent === 'message' && currentId === undefined) {
            return;
        }
        if (dataLines.length === 0) {
            currentEvent = 'message';
            return;
        }
        const frame: SseFrame = {
            event: currentEvent,
            data: dataLines.join('\n'),
        };
        if (currentId !== undefined) {
            frame.id = currentId;
        }
        currentEvent = 'message';
        dataLines = [];
        currentDataBytes = 0;
        onFrame(frame);
    };

    const processLine = (line: string): void => {
        if (stopped) {
            return;
        }
        if (line === '') {
            dispatchEvent();
            return;
        }
        if (line.startsWith(':')) {
            return;
        }
        const colonIdx = line.indexOf(':');
        let field = line;
        let value = '';
        if (colonIdx !== -1) {
            field = line.slice(0, colonIdx);
            value = line.slice(colonIdx + 1);
            if (value.startsWith(' ')) {
                value = value.slice(1);
            }
        }
        if (field === 'event') {
            currentEvent = value || 'message';
        } else if (field === 'data') {
            currentDataBytes += Buffer.byteLength(value, 'utf8');
            if (currentDataBytes > maxBufferBytes) {
                throw new Error('SSE event exceeded maximum buffer size.');
            }
            dataLines.push(value);
        } else if (field === 'id' && !value.includes('\0')) {
            currentId = value;
        }
    };

    const drainLines = (final: boolean): void => {
        // Hold a trailing '\r' across chunk boundaries in case '\n' follows in the next chunk.
        let holdCr = false;
        let source = rawBuffer;
        if (!final && source.endsWith('\r')) {
            source = source.slice(0, -1);
            holdCr = true;
        }

        let start = 0;
        const len = source.length;
        for (let i = 0; i < len; i++) {
            if (stopped) {
                rawBuffer = '';
                return;
            }
            const code = source.charCodeAt(i);
            if (code === 10 /* \n */ || code === 13 /* \r */) {
                const line = source.slice(start, i);
                if (code === 13 && i + 1 < len && source.charCodeAt(i + 1) === 10) {
                    i++;
                }
                start = i + 1;
                processLine(line);
            }
        }

        rawBuffer = source.slice(start) + (holdCr ? '\r' : '');
        if (stopped) {
            rawBuffer = '';
            return;
        }
        if (final) {
            if (rawBuffer.length > 0) {
                const tail = rawBuffer;
                rawBuffer = '';
                processLine(tail);
            }
            dispatchEvent();
        } else if (Buffer.byteLength(rawBuffer, 'utf8') > maxBufferBytes) {
            throw new Error('SSE stream buffer exceeded maximum limit.');
        }
    };

    return {
        push(chunk: string): void {
            if (!chunk || stopped) {
                return;
            }
            let normalized = chunk;
            if (isFirstChunk) {
                isFirstChunk = false;
                if (normalized.charCodeAt(0) === 0xfeff) {
                    normalized = normalized.slice(1);
                }
            }
            if (!normalized) {
                return;
            }
            rawBuffer += normalized;
            drainLines(false);
        },
        flush(): void {
            if (stopped) {
                rawBuffer = '';
                return;
            }
            drainLines(true);
        },
        stop(): void {
            stopped = true;
            rawBuffer = '';
            dataLines = [];
            currentDataBytes = 0;
        },
    };
}
