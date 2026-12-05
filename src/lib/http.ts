// Pure HTTP response helpers shared by the ping probe and chat-completion
// client. No network I/O here so the logic is unit-testable.

export function isSuccessStatus(statusCode?: number): boolean {
    return typeof statusCode === 'number' && statusCode >= 200 && statusCode < 300;
}

/** Turn an HTTP error response into a compact, human-readable message instead
 * of dumping the whole raw body (which could contain a long HTML page or an
 * unrelated JSON blob) into the UI. */
export function parseHttpError(statusCode: number, body: string): string {
    let detail = (body || '').trim();
    if (detail) {
        try {
            const parsed = JSON.parse(body);
            const candidate =
                parsed?.error?.message ??
                parsed?.message ??
                (typeof parsed?.error === 'string' ? parsed.error : undefined);
            if (typeof candidate === 'string' && candidate.trim()) {
                detail = candidate.trim();
            }
        } catch {
            // Body is not JSON: keep the trimmed text.
        }
    }
    if (detail.length > 500) {
        detail = `${detail.slice(0, 500)}…`;
    }
    return detail ? `HTTP ${statusCode}: ${detail}` : `HTTP ${statusCode}`;
}

export interface PingOutcome {
    ok: boolean;
    /** Latency in ms when the request reached the gateway. */
    latencyMs: number;
    /** Human-readable message (used for notifications). */
    message: string;
    /** Error text when ok === false. */
    error?: string;
}

/** Classify the outcome of a gateway ping. The previous implementation treated
 * ANY HTTP response (including 404/500) as "gateway available"; here a non-2xx
 * status is reported as a failure. */
export function classifyPing(input: {
    latencyMs?: number;
    statusCode?: number;
    error?: string;
}): PingOutcome {
    const latencyMs = typeof input.latencyMs === 'number' ? input.latencyMs : 0;
    if (input.error) {
        return { ok: false, latencyMs, error: input.error, message: `Ошибка проверки связи со шлюзом: ${input.error}` };
    }
    if (!isSuccessStatus(input.statusCode)) {
        const error = `Шлюз ответил HTTP ${input.statusCode}`;
        return { ok: false, latencyMs, error, message: `Ошибка проверки связи со шлюзом: ${error}` };
    }
    return {
        ok: true,
        latencyMs,
        message: `Шлюз NormaHub доступен. Пинг: ${latencyMs} мс (Прямой канал РФ, без VPN).`
    };
}

/** Extract assistant text from an OpenAI-compatible chat completion payload. */
export function extractCompletionText(payload: unknown): string {
    const content = (payload as any)?.choices?.[0]?.message?.content;
    if (typeof content === 'string' && content.trim()) {
        return content;
    }
    return 'Ответ пуст';
}
