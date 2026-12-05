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
}

const DEFAULT_MAX_BUFFER_BYTES = 2 * 1024 * 1024;

/**
 * Incremental WHATWG-compliant Server-Sent Events (SSE) parser.
 * Buffers across TCP chunks, supports LF/CRLF, joins multi-line `data:` with `\n`,
 * tracks `event:`/`id:`, ignores comments, and caps buffer growth against DoS.
 */
export function createSseFrameParser(
    onFrame: (frame: SseFrame) => void,
    options?: SseFrameParserOptions
): SseFrameParser {
    const maxBufferBytes = options?.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES;
    let rawBuffer = '';
    let currentEvent = 'message';
    let currentId: string | undefined;
    let dataLines: string[] = [];
    let currentDataBytes = 0;

    const dispatchEvent = (): void => {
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

    return {
        push(chunk: string): void {
            if (!chunk) {
                return;
            }
            rawBuffer += chunk;
            if (Buffer.byteLength(rawBuffer, 'utf8') > maxBufferBytes) {
                throw new Error('SSE stream buffer exceeded maximum limit.');
            }
            // Strip BOM if present at start of stream.
            if (rawBuffer.charCodeAt(0) === 0xfeff) {
                rawBuffer = rawBuffer.slice(1);
            }
            let newlineIdx = rawBuffer.indexOf('\n');
            while (newlineIdx !== -1) {
                let line = rawBuffer.slice(0, newlineIdx);
                if (line.endsWith('\r')) {
                    line = line.slice(0, -1);
                }
                rawBuffer = rawBuffer.slice(newlineIdx + 1);
                processLine(line);
                newlineIdx = rawBuffer.indexOf('\n');
            }
        },
        flush(): void {
            if (rawBuffer.length > 0) {
                const tail = rawBuffer.endsWith('\r') ? rawBuffer.slice(0, -1) : rawBuffer;
                rawBuffer = '';
                processLine(tail);
            }
            dispatchEvent();
        },
    };
}
