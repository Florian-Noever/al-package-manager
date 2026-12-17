import { compareVersionTexts } from '../../shared/alVersion';

import type { NuGetSource, SearchResultPackage } from './nugetSource';
import type { CatalogEntry } from '../core/searchIndex';

export interface CatalogStorage {
    read(name: string): Promise<string | undefined>;
    write(name: string, content: string): Promise<void>;
}

export interface SourceCatalog {
    readonly sourceId: string;
    readonly url: string;
    readonly fetchedAt: number;
    readonly entries: readonly CatalogEntry[];
}

type StoredEntry = [id: string, title: string, description: string, authors: string, latestVersion: string, versionCount: number, iconUrl?: string, projectUrl?: string];

interface StoredCatalog {
    readonly format: number;
    readonly url: string;
    readonly fetchedAt: number;
    readonly entries: readonly StoredEntry[];
}

const FORMAT = 1;
const DESCRIPTION_LIMIT = 600;

export class CatalogStore {
    private readonly storage: CatalogStorage;

    public constructor(storage: CatalogStorage) {
        this.storage = storage;
    }

    public async load(sourceId: string, url: string): Promise<SourceCatalog | undefined> {
        const text = await this.storage.read(fileName(sourceId));
        if (!text) {
            return undefined;
        }
        try {
            const stored = JSON.parse(text) as StoredCatalog;
            if (stored.format !== FORMAT || stored.url !== url || !Array.isArray(stored.entries)) {
                return undefined;
            }
            return {
                sourceId,
                url,
                fetchedAt: stored.fetchedAt,
                entries: stored.entries.map(entry => fromStored(sourceId, entry)),
            };
        } catch {
            return undefined;
        }
    }

    public async fetch(source: NuGetSource, options: { prerelease: boolean; signal?: AbortSignal; onProgress?: (count: number) => void }): Promise<SourceCatalog> {
        const results = await source.listAll({
            prerelease: options.prerelease,
            ...(options.signal ? { signal: options.signal } : {}),
            ...(options.onProgress ? { onPage: options.onProgress } : {}),
        });
        const entries = dedupe(results).map(result => toEntry(source.id, result));
        const catalog: SourceCatalog = { sourceId: source.id, url: source.descriptor.url, fetchedAt: Date.now(), entries };
        const stored: StoredCatalog = {
            format: FORMAT,
            url: catalog.url,
            fetchedAt: catalog.fetchedAt,
            entries: entries.map(toStored),
        };
        await this.storage.write(fileName(source.id), JSON.stringify(stored));
        return catalog;
    }
}

export function isStale(catalog: SourceCatalog, maxAgeMs: number, now = Date.now()): boolean {
    return now - catalog.fetchedAt > maxAgeMs;
}

export function toEntry(sourceId: string, result: SearchResultPackage): CatalogEntry {
    const latest = [...result.versions].sort(compareVersionTexts).at(-1) ?? result.version;
    return {
        sourceId,
        id: result.id,
        title: result.title,
        description: result.description.length > DESCRIPTION_LIMIT ? `${result.description.slice(0, DESCRIPTION_LIMIT)}…` : result.description,
        authors: result.authors,
        latestVersion: compareVersionTexts(result.version, latest) > 0 ? result.version : latest,
        versionCount: Math.max(result.versions.length, 1),
        ...(result.iconUrl ? { iconUrl: result.iconUrl } : {}),
        ...(result.projectUrl ? { projectUrl: result.projectUrl } : {}),
    };
}

function dedupe(results: readonly SearchResultPackage[]): SearchResultPackage[] {
    const seen = new Map<string, SearchResultPackage>();
    for (const result of results) {
        seen.set(result.id.toLowerCase(), result);
    }
    return [...seen.values()];
}

function fileName(sourceId: string): string {
    return `catalog-${sourceId}.json`;
}

function toStored(entry: CatalogEntry): StoredEntry {
    const stored: StoredEntry = [entry.id, entry.title, entry.description, entry.authors, entry.latestVersion, entry.versionCount];
    if (entry.iconUrl || entry.projectUrl) {
        stored.push(entry.iconUrl ?? '', entry.projectUrl ?? '');
    }
    return stored;
}

function fromStored(sourceId: string, stored: StoredEntry): CatalogEntry {
    const [id, title, description, authors, latestVersion, versionCount, iconUrl, projectUrl] = stored;
    return {
        sourceId,
        id,
        title,
        description,
        authors,
        latestVersion,
        versionCount,
        ...(iconUrl ? { iconUrl } : {}),
        ...(projectUrl ? { projectUrl } : {}),
    };
}
