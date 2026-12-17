import { compareVersionTexts } from '../../shared/alVersion';
import { PackageKind, parsePackageId } from '../../shared/packageId';

import type { PackageKind as PackageKindType } from '../../shared/packageId';

export interface CatalogEntry {
    readonly sourceId: string;
    readonly id: string;
    readonly title: string;
    readonly description: string;
    readonly authors: string;
    readonly latestVersion: string;
    readonly versionCount: number;
    readonly iconUrl?: string;
    readonly projectUrl?: string;
}

export interface PackageVariant {
    readonly packageId: string;
    readonly country: string | undefined;
    readonly kind: PackageKindType;
    readonly sourceIds: readonly string[];
    readonly latestVersion: string;
    readonly versionCount: number;
}

export interface IndexedPackage {
    readonly key: string;
    readonly appId: string | undefined;
    readonly title: string;
    readonly publisher: string;
    readonly description: string;
    readonly iconUrl: string | undefined;
    readonly projectUrl: string | undefined;
    readonly variants: readonly PackageVariant[];
    readonly sourceIds: readonly string[];
    readonly countries: readonly string[];
    readonly isTest: boolean;
}

export const SearchSort = {
    relevance: 'relevance',
    name: 'name',
    publisher: 'publisher',
} as const;
export type SearchSort = typeof SearchSort[keyof typeof SearchSort];

export const KindFilter = {
    any: 'any',
    symbols: 'symbols',
    app: 'app',
} as const;
export type KindFilter = typeof KindFilter[keyof typeof KindFilter];

export const ALL_COUNTRIES = 'all';
export const WORLDWIDE = 'W1';

export interface SearchQuery {
    readonly text: string;
    readonly sourceIds?: readonly string[];
    readonly publishers?: readonly string[];
    readonly country?: string;
    readonly kind?: KindFilter;
    readonly hideTests?: boolean;
    readonly sort?: SearchSort;
    readonly skip?: number;
    readonly take?: number;
}

export interface SearchHit {
    readonly item: IndexedPackage;
    readonly variant: PackageVariant;
    readonly score: number;
}

export interface PublisherFacet {
    readonly name: string;
    readonly count: number;
}

export interface SearchOutput {
    readonly total: number;
    readonly hits: readonly SearchHit[];
    readonly publishers: readonly PublisherFacet[];
}

interface IndexedRecord {
    readonly item: IndexedPackage;
    readonly title: string;
    readonly publisher: string;
    readonly description: string;
    readonly ids: string;
    readonly compactTitle: string;
    readonly compactPublisher: string;
    readonly compactIds: string;
}

interface ParsedQuery {
    readonly tokens: readonly string[];
    readonly whole: string;
    readonly publishers: readonly string[];
    readonly ids: readonly string[];
    readonly country: string | undefined;
}

const TEST_PATTERN = /test/i;

export class SearchIndex {
    private readonly records: IndexedRecord[];
    private readonly byKey = new Map<string, IndexedPackage>();

    public constructor(entries: readonly CatalogEntry[]) {
        const groups = new Map<string, CatalogEntry[]>();
        for (const entry of entries) {
            const parsed = parsePackageId(entry.id);
            const key = parsed.appId ?? entry.id.toLowerCase();
            const group = groups.get(key) ?? [];
            group.push(entry);
            groups.set(key, group);
        }
        this.records = [...groups.entries()].map(([key, group]) => {
            const item = buildPackage(key, group);
            this.byKey.set(key, item);
            const ids = item.variants.map(variant => variant.packageId).join(' ');
            return {
                item,
                title: normalize(item.title),
                publisher: normalize(item.publisher),
                description: normalize(item.description),
                ids: normalize(`${ids} ${item.appId ?? ''}`),
                compactTitle: compact(item.title),
                compactPublisher: compact(item.publisher),
                compactIds: compact(ids),
            };
        });
    }

    public get size(): number {
        return this.records.length;
    }

    public get(key: string): IndexedPackage | undefined {
        return this.byKey.get(key);
    }

    public countries(): string[] {
        const countries = new Set<string>();
        for (const record of this.records) {
            record.item.countries.forEach(country => countries.add(country));
        }
        return [...countries].sort();
    }

    public search(query: SearchQuery): SearchOutput {
        const parsed = parseQuery(query.text);
        const country = parsed.country ?? query.country ?? ALL_COUNTRIES;
        const kind = query.kind ?? KindFilter.any;
        const sources = query.sourceIds ? new Set(query.sourceIds) : undefined;
        const publishers = query.publishers && query.publishers.length > 0
            ? new Set(query.publishers.map(normalize))
            : undefined;

        const matches: SearchHit[] = [];
        const facetCounts = new Map<string, { name: string; count: number }>();
        for (const record of this.records) {
            const { item } = record;
            if (query.hideTests && item.isTest) {
                continue;
            }
            const variant = displayVariant(item, country, kind, sources);
            if (!variant) {
                continue;
            }
            const score = scoreRecord(record, parsed);
            if (score === undefined) {
                continue;
            }
            const facet = facetCounts.get(record.publisher) ?? { name: item.publisher, count: 0 };
            facet.count++;
            facetCounts.set(record.publisher, facet);
            if (publishers && !publishers.has(record.publisher)) {
                continue;
            }
            matches.push({ item, variant, score });
        }

        const sort = query.sort ?? SearchSort.relevance;
        matches.sort((a, b) => compareHits(a, b, sort, parsed.tokens.length > 0));
        const skip = Math.max(0, query.skip ?? 0);
        const take = Math.max(0, query.take ?? 100);
        return {
            total: matches.length,
            hits: matches.slice(skip, skip + take),
            publishers: [...facetCounts.values()]
                .filter(facet => facet.name !== '')
                .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
        };
    }
}

export function displayVariant(
    item: IndexedPackage,
    country: string = ALL_COUNTRIES,
    kind: KindFilter = KindFilter.any,
    sources?: ReadonlySet<string>,
): PackageVariant | undefined {
    const pool = item.variants.filter(variant => (kind === KindFilter.any || variant.kind === kind)
        && (!sources || variant.sourceIds.some(source => sources.has(source))));
    if (pool.length === 0) {
        return undefined;
    }
    const wanted = country.toUpperCase();
    if (wanted !== ALL_COUNTRIES.toUpperCase() && wanted !== WORLDWIDE) {
        return pool.find(variant => variant.country === wanted) ?? pool.find(variant => !variant.country);
    }
    if (wanted === WORLDWIDE) {
        return pool.find(variant => !variant.country);
    }
    return pool.find(variant => !variant.country) ?? pool[0];
}

function buildPackage(key: string, entries: readonly CatalogEntry[]): IndexedPackage {
    const variants = new Map<string, { packageId: string; country: string | undefined; kind: PackageKindType; sourceIds: string[]; latestVersion: string; versionCount: number }>();
    for (const entry of entries) {
        const parsed = parsePackageId(entry.id);
        const variantKey = entry.id.toLowerCase();
        const existing = variants.get(variantKey);
        if (existing) {
            if (!existing.sourceIds.includes(entry.sourceId)) {
                existing.sourceIds.push(entry.sourceId);
            }
            if (compareVersionTexts(entry.latestVersion, existing.latestVersion) > 0) {
                existing.latestVersion = entry.latestVersion;
            }
            existing.versionCount = Math.max(existing.versionCount, entry.versionCount);
        } else {
            variants.set(variantKey, {
                packageId: entry.id,
                country: parsed.country,
                kind: parsed.kind,
                sourceIds: [entry.sourceId],
                latestVersion: entry.latestVersion,
                versionCount: entry.versionCount,
            });
        }
    }
    const ordered = [...variants.values()].sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind)
        || (a.country ?? '').localeCompare(b.country ?? ''));
    const primaryEntry = entries.find(entry => !parsePackageId(entry.id).country) ?? entries[0];
    const parsed = parsePackageId(primaryEntry?.id ?? key);
    const title = primaryEntry?.title || parsed.name;
    return {
        key,
        appId: parsed.appId,
        title,
        publisher: primaryEntry?.authors || parsed.publisher,
        description: primaryEntry?.description ?? '',
        iconUrl: entries.find(entry => entry.iconUrl)?.iconUrl,
        projectUrl: entries.find(entry => entry.projectUrl)?.projectUrl,
        variants: ordered,
        sourceIds: [...new Set(entries.map(entry => entry.sourceId))],
        countries: [...new Set(ordered.map(variant => variant.country).filter((country): country is string => country !== undefined))].sort(),
        isTest: TEST_PATTERN.test(title) || TEST_PATTERN.test(parsed.name),
    };
}

function kindOrder(kind: PackageKindType): number {
    switch (kind) {
        case PackageKind.symbols:
            return 0;
        case PackageKind.app:
            return 1;
        default:
            return 2;
    }
}

function scoreRecord(record: IndexedRecord, query: ParsedQuery): number | undefined {
    for (const publisher of query.publishers) {
        if (!record.publisher.includes(publisher) && !record.compactPublisher.includes(compact(publisher))) {
            return undefined;
        }
    }
    for (const id of query.ids) {
        if (!record.ids.includes(id) && !record.compactIds.includes(compact(id))) {
            return undefined;
        }
    }
    let score = query.publishers.length > 0 || query.ids.length > 0 ? 10 : 0;
    for (const token of query.tokens) {
        const tokenCompact = compact(token);
        let best = 0;
        if (record.title.split(/\s+/).some(word => word.startsWith(token))) {
            best = Math.max(best, 60);
        } else if (record.title.includes(token) || (tokenCompact !== '' && record.compactTitle.includes(tokenCompact))) {
            best = Math.max(best, 40);
        }
        if (record.publisher.includes(token) || (tokenCompact !== '' && record.compactPublisher.includes(tokenCompact))) {
            best = Math.max(best, 25);
        }
        if (record.ids.includes(token) || (tokenCompact !== '' && record.compactIds.includes(tokenCompact))) {
            best = Math.max(best, 20);
        }
        if (best === 0 && record.description.includes(token)) {
            best = 5;
        }
        if (best === 0) {
            return undefined;
        }
        score += best;
    }
    if (query.whole !== '') {
        if (record.title === query.whole) {
            score += 1000;
        } else if (record.title.startsWith(query.whole)) {
            score += 300;
        }
        if (record.item.appId === query.whole || record.ids.split(' ').includes(query.whole)) {
            score += 2000;
        }
    }
    if (record.item.isTest) {
        score -= 15;
    }
    return score;
}

function compareHits(a: SearchHit, b: SearchHit, sort: SearchSort, hasText: boolean): number {
    switch (sort) {
        case SearchSort.name:
            return a.item.title.localeCompare(b.item.title);
        case SearchSort.publisher:
            return a.item.publisher.localeCompare(b.item.publisher) || a.item.title.localeCompare(b.item.title);
        case SearchSort.relevance:
            return (hasText ? b.score - a.score : 0)
                || (hasText ? b.variant.versionCount - a.variant.versionCount : 0)
                || a.item.title.localeCompare(b.item.title);
    }
}

function parseQuery(text: string): ParsedQuery {
    const tokens: string[] = [];
    const publishers: string[] = [];
    const ids: string[] = [];
    let country: string | undefined;
    const pattern = /(\w+):"([^"]*)"|(\w+):(\S+)|"([^"]*)"|(\S+)/g;
    for (const match of text.matchAll(pattern)) {
        const prefix = (match[1] ?? match[3])?.toLowerCase();
        const value = match[2] ?? match[4] ?? match[5] ?? match[6] ?? '';
        if (prefix === 'publisher' || prefix === 'author') {
            publishers.push(normalize(value));
        } else if (prefix === 'id' || prefix === 'appid' || prefix === 'packageid') {
            ids.push(normalize(value));
        } else if (prefix === 'country') {
            country = value.toUpperCase();
        } else if (prefix !== undefined) {
            tokens.push(normalize(`${prefix}:${value}`));
        } else if (value !== '') {
            tokens.push(...normalize(value).split(/\s+/).filter(token => token !== ''));
        }
    }
    return {
        tokens,
        whole: tokens.join(' '),
        publishers,
        ids,
        country,
    };
}

function normalize(text: string): string {
    return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function compact(text: string): string {
    return normalize(text).replace(/[^a-z0-9]/g, '');
}
