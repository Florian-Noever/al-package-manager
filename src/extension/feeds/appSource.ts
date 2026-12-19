import { mapWithConcurrency } from '../../shared/concurrency';
import { isGuid, normalizeAppId } from '../../shared/packageId';

import type { HttpClient } from './http';
import type { ListingDto } from '../../shared/dto';

export const APPSOURCE_CATALOG = 'https://catalogapi.azure.com/offers';
export const APPSOURCE_PRODUCT = 'https://appsource.microsoft.com/en-us/product/dynamics-365-business-central/';
export const APPS_PER_REQUEST = 15;

const API_VERSION = '2018-08-01-beta';
const PARALLEL_REQUESTS = 3;
const TIMEOUT_MS = 20_000;
const APP_ID_IN_LEGACY_ID = /PAPPID\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

export interface StoreOffer {
    readonly appId: string | undefined;
    readonly publisher: string;
    readonly icon: string | undefined;
    readonly listing: ListingDto | undefined;
}

export class AppSourceCatalog {
    private readonly http: HttpClient;
    private readonly endpoint: string;

    public constructor(http: HttpClient, endpoint = APPSOURCE_CATALOG) {
        this.http = http;
        this.endpoint = endpoint;
    }

    public async offersForApps(appIds: readonly string[], signal?: AbortSignal): Promise<Map<string, StoreOffer>> {
        const ids = [...new Set(appIds.map(normalizeAppId).filter(isGuid))];
        const batches = Array.from({ length: Math.ceil(ids.length / APPS_PER_REQUEST) }, (_, index) => ids.slice(index * APPS_PER_REQUEST, (index + 1) * APPS_PER_REQUEST));
        const answers = await mapWithConcurrency(batches, PARALLEL_REQUESTS, batch => this.query(batch.map(id => `contains(legacyId,'${id}')`).join(' or '), 50, signal));
        const offers = new Map<string, StoreOffer>();
        for (const offer of answers.flat()) {
            if (offer.appId && ids.includes(offer.appId) && (!offers.has(offer.appId) || (!offers.get(offer.appId)?.icon && offer.icon))) {
                offers.set(offer.appId, offer);
            }
        }
        return offers;
    }

    public async iconForPublisher(publisher: string, signal?: AbortSignal): Promise<string | undefined> {
        const name = publisher.trim();
        if (name === '') {
            return undefined;
        }
        const offers = await this.query(`publisherDisplayName eq '${name.replace(/'/g, "''")}'`, 3, signal);
        return offers.find(offer => offer.icon !== undefined)?.icon;
    }

    private async query(filter: string, top: number, signal?: AbortSignal): Promise<StoreOffer[]> {
        const parameters = new URLSearchParams({
            'api-version': API_VERSION,
            storefront: 'appsource',
            $filter: filter,
            $top: String(top),
        });
        const json = await this.http.json<{ items?: unknown }>(`${this.endpoint}?${parameters.toString()}`, { timeoutMs: TIMEOUT_MS, ...(signal ? { signal } : {}) });
        return Array.isArray(json.items) ? json.items.map(toOffer) : [];
    }
}

export function toOffer(value: unknown): StoreOffer {
    const record = asRecord(value);
    const legacyId = typeof record.legacyId === 'string' ? record.legacyId : '';
    const appId = APP_ID_IN_LEGACY_ID.exec(legacyId)?.[1];
    const icons = asRecord(record.iconFileUris);
    const icon = [icons.medium, icons.small, icons.large].find(isHttps);
    return {
        appId: appId ? normalizeAppId(appId) : undefined,
        publisher: typeof record.publisherDisplayName === 'string' ? record.publisherDisplayName : '',
        icon,
        listing: appId ? {
            url: `${APPSOURCE_PRODUCT}${encodeURIComponent(legacyId)}`,
            version: typeof record.offerVersion === 'string' && record.offerVersion !== '' ? record.offerVersion : undefined,
            helpUrl: isHttps(record.helpLink) ? record.helpLink : undefined,
            supportUrl: isHttps(record.supportUri) ? record.supportUri : undefined,
        } : undefined,
    };
}

function isHttps(value: unknown): value is string {
    return typeof value === 'string' && /^https:\/\//i.test(value);
}

function asRecord(value: unknown): Record<string, unknown> {
    return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}
