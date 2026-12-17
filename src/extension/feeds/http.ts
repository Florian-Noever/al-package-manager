export type Authorizer = (url: URL) => Promise<Record<string, string> | undefined>;

export class HttpError extends Error {
    public readonly status: number;
    public readonly url: string;

    public constructor(status: number, url: string, message: string) {
        super(message);
        this.name = 'HttpError';
        this.status = status;
        this.url = url;
    }
}

export interface RequestOptions {
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
    readonly authorize?: Authorizer;
    readonly accept?: string;
    readonly onProgress?: (received: number, total: number | undefined) => void;
}

export interface HttpClientOptions {
    readonly userAgent: string;
    readonly retries?: number;
    readonly fetch?: typeof fetch;
    readonly sleep?: (milliseconds: number) => Promise<void>;
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const DEFAULT_TIMEOUT_MS = 60_000;
const DOWNLOAD_TIMEOUT_MS = 30 * 60_000;

export class HttpClient {
    private readonly userAgent: string;
    private readonly retries: number;
    private readonly fetchImpl: typeof fetch;
    private readonly sleep: (milliseconds: number) => Promise<void>;

    public constructor(options: HttpClientOptions) {
        this.userAgent = options.userAgent;
        this.retries = options.retries ?? 3;
        this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
        this.sleep = options.sleep ?? (milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)));
    }

    public async json<T>(url: string, options: RequestOptions = {}): Promise<T> {
        const response = await this.send(url, { accept: 'application/json', ...options });
        try {
            return await response.json() as T;
        } catch {
            throw new HttpError(response.status, url, `${redactUrl(url)} did not return JSON`);
        }
    }

    public async text(url: string, options: RequestOptions = {}): Promise<string> {
        const response = await this.send(url, options);
        return await response.text();
    }

    public async bytes(url: string, options: RequestOptions = {}): Promise<Uint8Array> {
        const response = await this.send(url, { timeoutMs: DOWNLOAD_TIMEOUT_MS, ...options });
        const total = Number(response.headers.get('content-length')) || undefined;
        if (!response.body) {
            return new Uint8Array(await response.arrayBuffer());
        }
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let received = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) {
                break;
            }
            chunks.push(value);
            received += value.length;
            options.onProgress?.(received, total);
        }
        const result = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) {
            result.set(chunk, offset);
            offset += chunk.length;
        }
        return result;
    }

    private async send(url: string, options: RequestOptions): Promise<Response> {
        for (let attempt = 0; ; attempt++) {
            options.signal?.throwIfAborted();
            const headers: Record<string, string> = {
                'User-Agent': this.userAgent,
                Accept: options.accept ?? '*/*',
                ...await options.authorize?.(new URL(url)),
            };
            const timeout = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
            const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
            let response: Response;
            try {
                response = await this.fetchImpl(url, { headers, signal, redirect: 'follow' });
            } catch (error: unknown) {
                if (options.signal?.aborted) {
                    throw error;
                }
                if (attempt >= this.retries) {
                    throw new HttpError(0, url, `${redactUrl(url)} is unreachable: ${describeError(error)}`);
                }
                await this.sleep(backoff(attempt));
                continue;
            }
            if (response.ok) {
                return response;
            }
            if (RETRYABLE_STATUS.has(response.status) && attempt < this.retries) {
                await response.body?.cancel();
                await this.sleep(retryAfter(response) ?? backoff(attempt));
                continue;
            }
            await response.body?.cancel();
            throw new HttpError(response.status, url, describeStatus(response.status, url));
        }
    }
}

export function redactUrl(url: string): string {
    try {
        const parsed = new URL(url);
        parsed.username = '';
        parsed.password = '';
        return parsed.toString();
    } catch {
        return url;
    }
}

export function isAuthenticationError(error: unknown): boolean {
    return error instanceof HttpError && (error.status === 401 || error.status === 403);
}

export function isNotFound(error: unknown): boolean {
    return error instanceof HttpError && error.status === 404;
}

export function describeError(error: unknown): string {
    if (error instanceof HttpError) {
        return error.message;
    }
    if (error instanceof Error) {
        const cause = (error as { cause?: unknown }).cause;
        return cause instanceof Error ? `${error.message} (${cause.message})` : error.message;
    }
    return String(error);
}

function describeStatus(status: number, url: string): string {
    const target = redactUrl(url);
    switch (status) {
        case 401:
            return `${target} requires authentication`;
        case 403:
            return `${target} requires authentication or additional permissions`;
        case 404:
            return `${target} was not found`;
        default:
            return `${target} answered HTTP ${status}`;
    }
}

function backoff(attempt: number): number {
    return 500 * 2 ** attempt + Math.floor(Math.random() * 250);
}

function retryAfter(response: Response): number | undefined {
    const header = response.headers.get('retry-after');
    if (!header) {
        return undefined;
    }
    const seconds = Number(header);
    if (Number.isFinite(seconds)) {
        return Math.min(seconds, 60) * 1000;
    }
    const date = Date.parse(header);
    return Number.isNaN(date) ? undefined : Math.min(Math.max(0, date - Date.now()), 60_000);
}
