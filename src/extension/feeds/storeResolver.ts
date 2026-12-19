import { mapWithConcurrency } from '../../shared/concurrency';
import { normalizeAppId } from '../../shared/packageId';

import type { AppSourceCatalog, StoreOffer } from './appSource';
import type { IconDto, IconRequestDto, ListingDto } from '../../shared/dto';

export interface StoreStorage {
    read(): Promise<string | undefined>;
    write(content: string): Promise<void>;
}

export interface StoreResolverOptions {
    readonly catalog: Pick<AppSourceCatalog, 'offersForApps' | 'iconForPublisher'>;
    readonly storage: StoreStorage;
    readonly microsoftLogo: () => Promise<string | undefined>;
    readonly now?: () => number;
    readonly onError?: (error: unknown) => void;
    readonly saveDelayMs?: number;
}

interface Entry {
    readonly url: string | null;
    readonly tile: boolean;
    readonly at: number;
    readonly listing?: ListingDto;
}

interface Stored {
    readonly format: number;
    readonly apps: Record<string, Entry>;
    readonly publishers: Record<string, Entry>;
    readonly microsoft?: Entry;
}

const FORMAT = 2;
const DAY = 24 * 60 * 60 * 1000;
export const FOUND_TTL = 30 * DAY;
export const MISSING_TTL = 7 * DAY;
export const MICROSOFT_PUBLISHER = 'microsoft';
const MICROSOFT_LOGO = 'alpm:microsoft-logo';
const PARALLEL_PUBLISHER_LOOKUPS = 4;

export class StoreResolver {
    private readonly options: StoreResolverOptions;
    private readonly now: () => number;
    private readonly apps = new Map<string, Entry>();
    private readonly publishers = new Map<string, Entry>();
    private microsoft: Entry | undefined;
    private loading: Promise<void> | undefined;
    private readonly appLookups = new Map<string, Promise<IconDto | null>>();
    private readonly publisherLookups = new Map<string, Promise<Entry | undefined>>();
    private microsoftLookup: Promise<Entry | undefined> | undefined;
    private saveTimer: ReturnType<typeof setTimeout> | undefined;

    public constructor(options: StoreResolverOptions) {
        this.options = options;
        this.now = options.now ?? Date.now;
    }

    public async cached(requests: readonly IconRequestDto[]): Promise<Map<string, IconDto | null>> {
        await this.load();
        const result = new Map<string, IconDto | null>();
        for (const request of requests) {
            const appId = normalizeAppId(request.appId);
            const entry = this.freshApp(appId);
            if (entry) {
                result.set(appId, this.present(entry));
            }
        }
        return result;
    }

    public async resolve(requests: readonly IconRequestDto[]): Promise<Map<string, IconDto | null>> {
        await this.load();
        const result = new Map<string, IconDto | null>();
        const waiting = new Map<string, Promise<IconDto | null>>();
        const unknown = new Map<string, IconRequestDto>();
        for (const request of requests) {
            const appId = normalizeAppId(request.appId);
            if (result.has(appId) || waiting.has(appId) || unknown.has(appId)) {
                continue;
            }
            const entry = this.freshApp(appId);
            const running = this.appLookups.get(appId);
            if (entry) {
                result.set(appId, this.present(entry));
            } else if (running) {
                waiting.set(appId, running);
            } else {
                unknown.set(appId, { appId, publisher: request.publisher });
            }
        }
        if (unknown.size > 0) {
            const lookup = this.lookup([...unknown.values()]);
            for (const appId of unknown.keys()) {
                const promise = lookup.then(found => found.get(appId) ?? null);
                this.appLookups.set(appId, promise);
                waiting.set(appId, promise);
            }
            void lookup.finally(() => {
                for (const appId of unknown.keys()) {
                    this.appLookups.delete(appId);
                }
            });
        }
        for (const [appId, promise] of waiting) {
            result.set(appId, await promise);
        }
        return result;
    }

    public async listing(request: IconRequestDto): Promise<ListingDto | undefined> {
        await this.resolve([request]);
        return this.freshApp(normalizeAppId(request.appId))?.listing;
    }

    public async feedOnly(requests: readonly IconRequestDto[]): Promise<Map<string, IconDto | null>> {
        await this.load();
        const microsoftApps = requests.filter(request => isMicrosoft(request.publisher));
        const logo = microsoftApps.length > 0 ? (await this.microsoftLogo())?.url ?? null : null;
        return new Map(requests.map(request => [
            normalizeAppId(request.appId),
            logo !== null && isMicrosoft(request.publisher) ? { url: logo, tile: true } : null,
        ]));
    }

    public async flush(): Promise<void> {
        if (this.saveTimer) {
            clearTimeout(this.saveTimer);
            this.saveTimer = undefined;
            await this.save();
        }
    }

    private async lookup(requests: readonly IconRequestDto[]): Promise<Map<string, IconDto | null>> {
        let offers: Map<string, StoreOffer>;
        try {
            offers = await this.options.catalog.offersForApps(requests.map(request => request.appId));
        } catch (error: unknown) {
            this.options.onError?.(error);
            return new Map(requests.map(request => [request.appId, null]));
        }
        const entries = await mapWithConcurrency(requests, PARALLEL_PUBLISHER_LOOKUPS, async (request): Promise<Entry | undefined> => {
            const offer = offers.get(request.appId);
            const listing = offer?.listing ? { listing: offer.listing } : {};
            if (offer?.icon) {
                return { url: offer.icon, tile: false, at: this.now(), ...listing };
            }
            const fallback = await this.fallback(request.publisher);
            return fallback && { ...fallback, ...listing };
        });
        const result = new Map<string, IconDto | null>();
        requests.forEach((request, index) => {
            const entry = entries[index];
            if (entry) {
                this.apps.set(request.appId, entry);
                this.scheduleSave();
            }
            result.set(request.appId, entry ? this.present(entry) : null);
        });
        return result;
    }

    private async fallback(publisher: string): Promise<Entry | undefined> {
        const key = publisher.trim().toLowerCase();
        if (key === '') {
            return { url: null, tile: false, at: this.now() };
        }
        if (key === MICROSOFT_PUBLISHER) {
            const logo = await this.microsoftLogo();
            return logo && { url: logo.url === null ? null : MICROSOFT_LOGO, tile: true, at: this.now() };
        }
        const cached = this.fresh(this.publishers.get(key));
        if (cached) {
            return { url: cached.url, tile: cached.tile, at: this.now() };
        }
        let running = this.publisherLookups.get(key);
        if (!running) {
            running = this.options.catalog.iconForPublisher(publisher)
                .then((url): Entry => {
                    const entry: Entry = { url: url ?? null, tile: false, at: this.now() };
                    this.publishers.set(key, entry);
                    return entry;
                })
                .catch((error: unknown) => {
                    this.options.onError?.(error);
                    return undefined;
                })
                .finally(() => this.publisherLookups.delete(key));
            this.publisherLookups.set(key, running);
        }
        return running;
    }

    private microsoftLogo(): Promise<Entry | undefined> {
        const cached = this.fresh(this.microsoft);
        if (cached) {
            return Promise.resolve(cached);
        }
        this.microsoftLookup ??= this.options.microsoftLogo()
            .then((url): Entry => {
                const entry: Entry = { url: url ?? null, tile: true, at: this.now() };
                this.microsoft = entry;
                this.scheduleSave();
                return entry;
            })
            .catch((error: unknown) => {
                this.options.onError?.(error);
                return undefined;
            })
            .finally(() => {
                this.microsoftLookup = undefined;
            });
        return this.microsoftLookup;
    }

    private freshApp(appId: string): Entry | undefined {
        const entry = this.fresh(this.apps.get(appId));
        if (entry?.url === MICROSOFT_LOGO && !this.fresh(this.microsoft)?.url) {
            return undefined;
        }
        return entry;
    }

    private present(entry: Entry): IconDto | null {
        const url = entry.url === MICROSOFT_LOGO ? this.microsoft?.url ?? null : entry.url;
        return url === null ? null : { url, tile: entry.tile };
    }

    private fresh(entry: Entry | undefined): Entry | undefined {
        if (!entry) {
            return undefined;
        }
        const age = this.now() - entry.at;
        return age >= 0 && age < (entry.url === null ? MISSING_TTL : FOUND_TTL) ? entry : undefined;
    }

    private load(): Promise<void> {
        this.loading ??= this.options.storage.read()
            .then((text) => {
                if (text) {
                    this.restore(JSON.parse(text) as Partial<Stored>);
                }
            })
            .catch((error: unknown) => {
                this.options.onError?.(error);
            });
        return this.loading;
    }

    private restore(stored: Partial<Stored>): void {
        if (stored.format !== FORMAT) {
            return;
        }
        for (const [appId, entry] of Object.entries(stored.apps ?? {})) {
            if (isEntry(entry)) {
                this.apps.set(appId, entry);
            }
        }
        for (const [publisher, entry] of Object.entries(stored.publishers ?? {})) {
            if (isEntry(entry)) {
                this.publishers.set(publisher, entry);
            }
        }
        if (isEntry(stored.microsoft)) {
            this.microsoft = stored.microsoft;
        }
    }

    private scheduleSave(): void {
        this.saveTimer ??= setTimeout(() => {
            this.saveTimer = undefined;
            void this.save();
        }, this.options.saveDelayMs ?? 2000);
    }

    private async save(): Promise<void> {
        const keep = (entries: Map<string, Entry>): Record<string, Entry> =>
            Object.fromEntries([...entries].filter(([, entry]) => this.fresh(entry) !== undefined));
        const microsoft = this.fresh(this.microsoft);
        const stored: Stored = {
            format: FORMAT,
            apps: keep(this.apps),
            publishers: keep(this.publishers),
            ...(microsoft ? { microsoft } : {}),
        };
        try {
            await this.options.storage.write(JSON.stringify(stored));
        } catch (error: unknown) {
            this.options.onError?.(error);
        }
    }
}

function isMicrosoft(publisher: string): boolean {
    return publisher.trim().toLowerCase() === MICROSOFT_PUBLISHER;
}

function isEntry(value: unknown): value is Entry {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    const entry = value as Record<string, unknown>;
    return (entry.url === null || typeof entry.url === 'string') && typeof entry.at === 'number' && typeof entry.tile === 'boolean';
}
