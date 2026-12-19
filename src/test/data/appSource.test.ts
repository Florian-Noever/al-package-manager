import { describe, expect, it, vi } from 'vitest';

import { APPSOURCE_CATALOG, APPSOURCE_PRODUCT, AppSourceCatalog, toOffer } from '../../extension/feeds/appSource';
import { HttpClient } from '../../extension/feeds/http';
import { FOUND_TTL, MISSING_TTL, StoreResolver } from '../../extension/feeds/storeResolver';

import type { StoreOffer } from '../../extension/feeds/appSource';
import type { StoreStorage } from '../../extension/feeds/storeResolver';

const BANKING = '0ecdfda1-ed72-415c-b929-093b2e2e98ad';
const CORE = '4b915d7e-c02a-435f-85ab-649086c1e002';
const BASE = '437dbf0e-84ff-417a-965d-ed2bb9650972';
const SYSTEM_APP = '63ca2fa4-4f03-4f2b-a480-172fef340d3f';
const BANKING_ICON = 'https://catalogartifact.azureedge.net/publicartifacts/continia365.continia-banking-usa/image2_Continia.png';
const PUBLISHER_ICON = 'https://catalogartifact.azureedge.net/publicartifacts/continia365.document-capture/icon.png';
const MICROSOFT_LOGO = 'data:image/png;base64,iVBORw0KGgo=';
const DAY = 24 * 60 * 60 * 1000;

function offer(appId: string, icons: Record<string, string>, publisher = 'Continia Software'): Record<string, unknown> {
    return { legacyId: `PUBID.continia365|AID.some-offer|PAPPID.${appId}`, publisherDisplayName: publisher, iconFileUris: icons };
}

function catalogAnswering(answer: (filter: string) => unknown[]) {
    const urls: string[] = [];
    const filters: string[] = [];
    const fetch = vi.fn((input: string | URL | Request) => {
        const url = new URL(input instanceof Request ? input.url : input);
        const filter = url.searchParams.get('$filter') ?? '';
        urls.push(url.href);
        filters.push(filter);
        return Promise.resolve(new Response(JSON.stringify({ items: answer(filter) }), { status: 200, headers: { 'content-type': 'application/json' } }));
    });
    const catalog = new AppSourceCatalog(new HttpClient({ userAgent: 'test', retries: 0, fetch }));
    return { catalog, filters, urls };
}

function guid(index: number): string {
    return `00000000-0000-0000-0000-${index.toString().padStart(12, '0')}`;
}

describe('AppSourceCatalog', () => {
    it('finds the icon of an app by the app ID in its offer', async () => {
        const { catalog, filters, urls } = catalogAnswering(() => [offer(BANKING, { small: 'https://cdn/small.png', medium: BANKING_ICON })]);
        const offers = await catalog.offersForApps([BANKING.toUpperCase()]);
        expect(offers.get(BANKING)?.icon).toBe(BANKING_ICON);
        expect(filters).toEqual([`contains(legacyId,'${BANKING}')`]);
        expect(urls[0]).toContain(`${APPSOURCE_CATALOG}?api-version=2018-08-01-beta&storefront=appsource`);
    });

    it('asks for fifteen apps at a time and skips anything that is not an app ID', async () => {
        const { catalog, filters } = catalogAnswering(() => []);
        const ids = Array.from({ length: 31 }, (_, index) => guid(index));
        await catalog.offersForApps([...ids, ids[0], 'not-a-guid', "') or true or ('"]);
        expect(filters).toHaveLength(3);
        expect(filters.map(filter => filter.split(' or ').length)).toEqual([15, 15, 1]);
        expect(filters.join(' ')).not.toContain('not-a-guid');
    });

    it('ignores offers of apps that were not asked for', async () => {
        const { catalog } = catalogAnswering(() => [offer(CORE, { medium: PUBLISHER_ICON }), offer(BANKING, { medium: BANKING_ICON })]);
        const offers = await catalog.offersForApps([BANKING]);
        expect([...offers.keys()]).toEqual([BANKING]);
    });

    it('looks up a publisher by its display name, quotes escaped', async () => {
        const { catalog, filters } = catalogAnswering(() => [offer(BANKING, {}), offer(CORE, { medium: PUBLISHER_ICON })]);
        expect(await catalog.iconForPublisher("O'Neill Software")).toBe(PUBLISHER_ICON);
        expect(filters).toEqual(["publisherDisplayName eq 'O''Neill Software'"]);
        expect(await catalog.iconForPublisher('  ')).toBeUndefined();
        expect(filters).toHaveLength(1);
    });

    it('prefers the medium icon and only takes https addresses', () => {
        expect(toOffer(offer(BANKING, { large: 'https://cdn/large.png', small: 'https://cdn/small.png' })).icon).toBe('https://cdn/small.png');
        expect(toOffer(offer(BANKING, { medium: 'http://cdn/medium.png', large: 'https://cdn/large.png' })).icon).toBe('https://cdn/large.png');
        expect(toOffer({ legacyId: 'PUBID.x|AID.y' })).toEqual({ appId: undefined, publisher: '', icon: undefined, listing: undefined });
    });

    it('links to the AppSource listing and keeps its version, help and support links', () => {
        const listing = toOffer({ ...offer(BANKING, {}), offerVersion: '29.2.1.286565', helpLink: 'https://docs.continia.com/', supportUri: 'http://insecure.example/' }).listing;
        expect(listing).toEqual({
            url: `${APPSOURCE_PRODUCT}PUBID.continia365%7CAID.some-offer%7CPAPPID.${BANKING}`,
            version: '29.2.1.286565',
            helpUrl: 'https://docs.continia.com/',
            supportUrl: undefined,
        });
    });
});

interface Harness {
    readonly resolver: StoreResolver;
    readonly catalog: { offersForApps: ReturnType<typeof vi.fn>; iconForPublisher: ReturnType<typeof vi.fn> };
    readonly microsoftLogo: ReturnType<typeof vi.fn>;
    readonly storage: StoreStorage & { content: string | undefined };
    readonly clock: { now: number };
}

function harness(options: { own?: Record<string, string>; publishers?: Record<string, string>; logo?: string; storage?: Harness['storage']; clock?: { now: number } } = {}): Harness {
    const clock = options.clock ?? { now: Date.UTC(2026, 11, 1) };
    const catalog = {
        offersForApps: vi.fn((ids: readonly string[]) => Promise.resolve(new Map(ids.flatMap(id => (options.own?.[id] ? [[id, storeOffer(id, options.own[id])] as [string, StoreOffer]] : []))))),
        iconForPublisher: vi.fn((publisher: string) => Promise.resolve(options.publishers?.[publisher])),
    };
    const microsoftLogo = vi.fn(() => Promise.resolve(options.logo));
    const storage = options.storage ?? {
        content: undefined as string | undefined,
        read() {
            return Promise.resolve(this.content);
        },
        write(content: string) {
            this.content = content;
            return Promise.resolve();
        },
    };
    const resolver = new StoreResolver({ catalog, storage, microsoftLogo, now: () => clock.now, saveDelayMs: 60_000 });
    return { resolver, catalog, microsoftLogo, storage, clock };
}

function storeOffer(appId: string, icon: string): StoreOffer {
    return { appId, publisher: 'Continia Software', icon, listing: { url: `${APPSOURCE_PRODUCT}${appId}`, version: '29.2.1.286565', helpUrl: undefined, supportUrl: undefined } };
}

describe('StoreResolver', () => {
    it('uses the app\'s own store icon and remembers it', async () => {
        const { resolver, catalog } = harness({ own: { [BANKING]: BANKING_ICON } });
        const first = await resolver.resolve([{ appId: BANKING, publisher: 'Continia Software' }]);
        expect(first.get(BANKING)).toEqual({ url: BANKING_ICON, tile: false });
        const cached = await resolver.cached([{ appId: BANKING.toUpperCase(), publisher: 'Continia Software' }]);
        expect(cached.get(BANKING)).toEqual({ url: BANKING_ICON, tile: false });
        await resolver.resolve([{ appId: BANKING, publisher: 'Continia Software' }]);
        expect(catalog.offersForApps).toHaveBeenCalledTimes(1);
    });

    it('falls back to the publisher\'s icon, asking once per publisher', async () => {
        const { resolver, catalog } = harness({ publishers: { 'Continia Software': PUBLISHER_ICON } });
        const icons = await resolver.resolve([
            { appId: CORE, publisher: 'Continia Software' },
            { appId: BANKING, publisher: 'Continia Software' },
        ]);
        expect(icons.get(CORE)).toEqual({ url: PUBLISHER_ICON, tile: false });
        expect(icons.get(BANKING)).toEqual({ url: PUBLISHER_ICON, tile: false });
        expect(catalog.iconForPublisher).toHaveBeenCalledTimes(1);
    });

    it('gives Microsoft\'s apps the Business Central logo on a tile, loaded once', async () => {
        const { resolver, catalog, microsoftLogo, storage } = harness({ logo: MICROSOFT_LOGO });
        const icons = await resolver.resolve([
            { appId: BASE, publisher: 'Microsoft' },
            { appId: SYSTEM_APP, publisher: 'Microsoft' },
        ]);
        expect(icons.get(BASE)).toEqual({ url: MICROSOFT_LOGO, tile: true });
        expect(icons.get(SYSTEM_APP)).toEqual({ url: MICROSOFT_LOGO, tile: true });
        expect(microsoftLogo).toHaveBeenCalledTimes(1);
        expect(catalog.iconForPublisher).not.toHaveBeenCalled();
        await resolver.flush();
        expect(storage.content?.split(MICROSOFT_LOGO)).toHaveLength(2);
    });

    it('remembers that an app has no icon, for a week', async () => {
        const { resolver, catalog, clock } = harness();
        expect((await resolver.resolve([{ appId: CORE, publisher: 'Nobody' }])).get(CORE)).toBeNull();
        clock.now += MISSING_TTL - DAY;
        expect((await resolver.cached([{ appId: CORE, publisher: 'Nobody' }])).get(CORE)).toBeNull();
        clock.now += 2 * DAY;
        expect((await resolver.cached([{ appId: CORE, publisher: 'Nobody' }])).has(CORE)).toBe(false);
        await resolver.resolve([{ appId: CORE, publisher: 'Nobody' }]);
        expect(catalog.offersForApps).toHaveBeenCalledTimes(2);
    });

    it('looks a found icon up again after a month', async () => {
        const { resolver, catalog, clock } = harness({ own: { [BANKING]: BANKING_ICON } });
        await resolver.resolve([{ appId: BANKING, publisher: 'Continia Software' }]);
        clock.now += FOUND_TTL + DAY;
        expect((await resolver.cached([{ appId: BANKING, publisher: 'Continia Software' }])).size).toBe(0);
        await resolver.resolve([{ appId: BANKING, publisher: 'Continia Software' }]);
        expect(catalog.offersForApps).toHaveBeenCalledTimes(2);
    });

    it('does not remember failed lookups', async () => {
        const onError = vi.fn();
        const catalog = { offersForApps: vi.fn(() => Promise.reject(new Error('offline'))), iconForPublisher: vi.fn() };
        const storage = { read: () => Promise.resolve(undefined), write: vi.fn(() => Promise.resolve()) };
        const resolver = new StoreResolver({ catalog, storage, microsoftLogo: () => Promise.resolve(undefined), onError });
        expect((await resolver.resolve([{ appId: CORE, publisher: 'Continia Software' }])).get(CORE)).toBeNull();
        expect((await resolver.cached([{ appId: CORE, publisher: 'Continia Software' }])).size).toBe(0);
        expect(onError).toHaveBeenCalledOnce();
        await resolver.flush();
        expect(storage.write).not.toHaveBeenCalled();
    });

    it('shares one lookup between requests for the same app', async () => {
        const { resolver, catalog } = harness({ own: { [BANKING]: BANKING_ICON } });
        const [first, second] = await Promise.all([
            resolver.resolve([{ appId: BANKING, publisher: 'Continia Software' }]),
            resolver.resolve([{ appId: BANKING, publisher: 'Continia Software' }]),
        ]);
        expect(second.get(BANKING)).toEqual(first.get(BANKING));
        expect(catalog.offersForApps).toHaveBeenCalledTimes(1);
    });

    it('keeps its answers on disk between sessions', async () => {
        const first = harness({ own: { [BANKING]: BANKING_ICON }, logo: MICROSOFT_LOGO });
        await first.resolver.resolve([{ appId: BANKING, publisher: 'Continia Software' }, { appId: BASE, publisher: 'Microsoft' }]);
        await first.resolver.flush();
        const second = harness({ storage: first.storage, clock: first.clock });
        const cached = await second.resolver.cached([{ appId: BANKING, publisher: 'Continia Software' }, { appId: BASE, publisher: 'Microsoft' }]);
        expect(cached.get(BANKING)).toEqual({ url: BANKING_ICON, tile: false });
        expect(cached.get(BASE)).toEqual({ url: MICROSOFT_LOGO, tile: true });
        expect(second.catalog.offersForApps).not.toHaveBeenCalled();
    });

    it('keeps the AppSource listing of an app and serves it from the cache', async () => {
        const { resolver, catalog } = harness({ own: { [BANKING]: BANKING_ICON } });
        const listing = await resolver.listing({ appId: BANKING, publisher: 'Continia Software' });
        expect(listing).toMatchObject({ url: `${APPSOURCE_PRODUCT}${BANKING}`, version: '29.2.1.286565' });
        expect(await resolver.listing({ appId: BANKING.toUpperCase(), publisher: 'Continia Software' })).toEqual(listing);
        expect(catalog.offersForApps).toHaveBeenCalledTimes(1);
        expect(await resolver.listing({ appId: CORE, publisher: 'Nobody' })).toBeUndefined();
    });

    it('keeps an app\'s listing when its icon comes from the publisher', async () => {
        const catalog = {
            offersForApps: vi.fn(() => Promise.resolve(new Map([[CORE, { ...storeOffer(CORE, ''), icon: undefined }]]))),
            iconForPublisher: vi.fn(() => Promise.resolve(PUBLISHER_ICON)),
        };
        const storage = { read: () => Promise.resolve(undefined), write: () => Promise.resolve() };
        const resolver = new StoreResolver({ catalog, storage, microsoftLogo: () => Promise.resolve(undefined) });
        expect((await resolver.resolve([{ appId: CORE, publisher: 'Continia Software' }])).get(CORE)).toEqual({ url: PUBLISHER_ICON, tile: false });
        expect((await resolver.listing({ appId: CORE, publisher: 'Continia Software' }))?.url).toBe(`${APPSOURCE_PRODUCT}${CORE}`);
    });

    it('without AppSource, still gives Microsoft\'s apps the logo from the feed', async () => {
        const { resolver, catalog, microsoftLogo } = harness({ logo: MICROSOFT_LOGO });
        const icons = await resolver.feedOnly([{ appId: BASE, publisher: 'Microsoft' }, { appId: CORE, publisher: 'Continia Software' }]);
        expect(icons.get(BASE)).toEqual({ url: MICROSOFT_LOGO, tile: true });
        expect(icons.get(CORE)).toBeNull();
        expect(catalog.offersForApps).not.toHaveBeenCalled();
        expect(catalog.iconForPublisher).not.toHaveBeenCalled();
        await resolver.feedOnly([{ appId: SYSTEM_APP, publisher: 'Microsoft' }]);
        expect(microsoftLogo).toHaveBeenCalledTimes(1);
    });

    it('starts afresh when the stored file is unreadable', async () => {
        const onError = vi.fn();
        const catalog = { offersForApps: vi.fn(() => Promise.resolve(new Map<string, StoreOffer>())), iconForPublisher: vi.fn(() => Promise.resolve(undefined)) };
        const storage = { read: () => Promise.resolve('{ not json'), write: () => Promise.resolve() };
        const resolver = new StoreResolver({ catalog, storage, microsoftLogo: () => Promise.resolve(undefined), onError });
        expect((await resolver.cached([{ appId: CORE, publisher: 'Continia Software' }])).size).toBe(0);
        expect(onError).toHaveBeenCalledOnce();
    });
});
