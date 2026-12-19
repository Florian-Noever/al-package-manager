import * as vscode from 'vscode';

import { SourceStatus } from '../../shared/dto';
import { SearchIndex } from '../core/searchIndex';
import { CatalogStore, isStale, toEntry } from '../feeds/catalogStore';
import { isFolderLocation } from '../feeds/folderFeed';
import { describeError, isAuthenticationError } from '../feeds/http';
import { Logger } from '../services/logger';

import type { CatalogEntry } from '../core/searchIndex';
import type { SourceCatalog } from '../feeds/catalogStore';
import type { NuGetSource } from '../feeds/nugetSource';
import type { SourceRegistry } from '../sources/sourceRegistry';

export interface CatalogState {
    readonly status: SourceStatus;
    readonly count: number | undefined;
    readonly fetchedAt: number | undefined;
    readonly message: string | undefined;
}

const HOUR = 60 * 60 * 1000;
const FOLDER_MAX_AGE = 60_000;

export class CatalogService implements vscode.Disposable {
    private readonly store: CatalogStore;
    private readonly registry: SourceRegistry;
    private readonly options: () => { maxAgeHours: number; prerelease: boolean };
    private readonly catalogs = new Map<string, SourceCatalog>();
    private readonly states = new Map<string, CatalogState>();
    private readonly loading = new Map<string, Promise<void>>();
    private index: SearchIndex | undefined;
    private readonly changed = new vscode.EventEmitter<void>();
    public readonly onDidChange = this.changed.event;

    public constructor(storageRoot: vscode.Uri, registry: SourceRegistry, options: () => { maxAgeHours: number; prerelease: boolean }) {
        const folder = vscode.Uri.joinPath(storageRoot, 'catalogs');
        this.store = new CatalogStore({
            read: async (name) => {
                try {
                    return new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder, name)));
                } catch {
                    return undefined;
                }
            },
            write: async (name, content) => {
                await vscode.workspace.fs.createDirectory(folder);
                await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(folder, name), new TextEncoder().encode(content));
            },
        });
        this.registry = registry;
        this.options = options;
    }

    public dispose(): void {
        this.changed.dispose();
    }

    public state(sourceId: string): CatalogState {
        return this.states.get(sourceId) ?? { status: SourceStatus.idle, count: undefined, fetchedAt: undefined, message: undefined };
    }

    public isPartial(): boolean {
        return this.registry.browsable().some(source => !this.catalogs.has(source.id) && this.state(source.id).status === SourceStatus.loading);
    }

    public async ensureLoaded(force = false): Promise<void> {
        const sources = this.registry.browsable();
        for (const id of [...this.catalogs.keys()]) {
            if (!sources.some(source => source.id === id)) {
                this.catalogs.delete(id);
                this.index = undefined;
            }
        }
        await Promise.all(sources.map(source => this.ensureSource(source, force)));
    }

    public getIndex(): SearchIndex {
        this.index ??= new SearchIndex(this.registry.browsable().flatMap(source => this.catalogs.get(source.id)?.entries ?? []));
        return this.index;
    }

    public async liveSearch(text: string, signal?: AbortSignal): Promise<CatalogEntry[]> {
        const pending = this.registry.browsable().filter(source => !this.catalogs.has(source.id));
        if (text.trim() === '' || pending.length === 0) {
            return [];
        }
        const query = text.trim().replace(/\s+/g, '');
        const results = await Promise.all(pending.map(async (source) => {
            try {
                return (await source.search(query, { take: 50, prerelease: this.options().prerelease, ...(signal ? { signal } : {}) }))
                    .map(result => toEntry(source.id, result));
            } catch {
                return [];
            }
        }));
        return results.flat();
    }

    private ensureSource(source: NuGetSource, force: boolean): Promise<void> {
        const running = this.loading.get(source.id);
        if (running) {
            return running;
        }
        const work = this.loadSource(source, force).finally(() => this.loading.delete(source.id));
        this.loading.set(source.id, work);
        return work;
    }

    private async loadSource(source: NuGetSource, force: boolean): Promise<void> {
        const { maxAgeHours, prerelease } = this.options();
        let catalog = this.catalogs.get(source.id);
        if (!catalog) {
            catalog = await this.store.load(source.id, source.descriptor.url);
            if (catalog) {
                this.accept(source.id, catalog);
            }
        }
        const maxAge = isFolderLocation(source.descriptor.url) ? FOLDER_MAX_AGE : maxAgeHours * HOUR;
        if (catalog && !force && !isStale(catalog, maxAge)) {
            return;
        }
        this.setState(source.id, { status: SourceStatus.loading, count: catalog?.entries.length, fetchedAt: catalog?.fetchedAt, message: undefined });
        try {
            const fresh = await this.store.fetch(source, {
                prerelease,
                onProgress: count => this.setState(source.id, { status: SourceStatus.loading, count, fetchedAt: catalog?.fetchedAt, message: undefined }),
            });
            this.accept(source.id, fresh);
            Logger.info(`Loaded ${fresh.entries.length} packages from ${source.descriptor.name}.`);
        } catch (error: unknown) {
            const message = describeError(error);
            Logger.warn(`Could not list ${source.descriptor.name}: ${message}`);
            this.setState(source.id, {
                status: isAuthenticationError(error) ? SourceStatus.signInRequired : SourceStatus.error,
                count: catalog?.entries.length,
                fetchedAt: catalog?.fetchedAt,
                message,
            });
        }
    }

    private accept(sourceId: string, catalog: SourceCatalog): void {
        this.catalogs.set(sourceId, catalog);
        this.index = undefined;
        this.setState(sourceId, { status: SourceStatus.ready, count: catalog.entries.length, fetchedAt: catalog.fetchedAt, message: undefined });
    }

    private setState(sourceId: string, state: CatalogState): void {
        this.states.set(sourceId, state);
        this.changed.fire();
    }
}
