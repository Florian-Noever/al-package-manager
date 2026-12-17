import * as vscode from 'vscode';

import { Logger } from '../services/logger';
import { deleteQuietly, writeFileAtomic } from './fileOps';

interface IndexEntry {
    readonly key: string;
    readonly size: number;
    lastUsed: number;
}

const INDEX_FILE = 'index.json';

export class GlobalPackageCache {
    private readonly root: vscode.Uri;
    private readonly maxBytes: () => number;
    private entries: Map<string, IndexEntry> | undefined;
    private saving: Promise<void> = Promise.resolve();

    public constructor(storageRoot: vscode.Uri, maxBytes: () => number) {
        this.root = vscode.Uri.joinPath(storageRoot, 'packages');
        this.maxBytes = maxBytes;
    }

    public async get(packageId: string, version: string): Promise<Uint8Array | undefined> {
        const key = cacheKey(packageId, version);
        const entries = await this.load();
        const entry = entries.get(key);
        if (!entry) {
            return undefined;
        }
        try {
            const bytes = await vscode.workspace.fs.readFile(this.fileFor(key));
            entry.lastUsed = Date.now();
            this.persist();
            return bytes;
        } catch {
            entries.delete(key);
            this.persist();
            return undefined;
        }
    }

    public async put(packageId: string, version: string, bytes: Uint8Array): Promise<void> {
        const key = cacheKey(packageId, version);
        const entries = await this.load();
        await writeFileAtomic(this.fileFor(key), bytes);
        entries.set(key, { key, size: bytes.length, lastUsed: Date.now() });
        await this.evict(entries, key);
        this.persist();
    }

    public async totalSize(): Promise<number> {
        return [...(await this.load()).values()].reduce((sum, entry) => sum + entry.size, 0);
    }

    public async clear(): Promise<void> {
        await deleteQuietly(this.root);
        this.entries = new Map();
        this.persist();
    }

    private async evict(entries: Map<string, IndexEntry>, keep: string): Promise<void> {
        let total = [...entries.values()].reduce((sum, entry) => sum + entry.size, 0);
        const limit = this.maxBytes();
        const oldest = [...entries.values()].filter(entry => entry.key !== keep).sort((a, b) => a.lastUsed - b.lastUsed);
        for (const entry of oldest) {
            if (total <= limit) {
                break;
            }
            await deleteQuietly(this.fileFor(entry.key));
            entries.delete(entry.key);
            total -= entry.size;
            Logger.debug(`Evicted ${entry.key} from the download cache.`);
        }
    }

    private async load(): Promise<Map<string, IndexEntry>> {
        if (this.entries) {
            return this.entries;
        }
        try {
            const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(this.root, INDEX_FILE)));
            const parsed = JSON.parse(text) as IndexEntry[];
            this.entries = new Map(parsed.filter(entry => typeof entry.key === 'string').map(entry => [entry.key, { ...entry }]));
        } catch {
            this.entries = new Map();
        }
        return this.entries;
    }

    private persist(): void {
        const snapshot = JSON.stringify([...(this.entries ?? new Map<string, IndexEntry>()).values()]);
        this.saving = this.saving
            .then(() => writeFileAtomic(vscode.Uri.joinPath(this.root, INDEX_FILE), new TextEncoder().encode(snapshot)))
            .catch((error: unknown) => Logger.warn(`Could not save the download cache index: ${String(error)}`));
    }

    private fileFor(key: string): vscode.Uri {
        return vscode.Uri.joinPath(this.root, `${key}.nupkg`);
    }
}

function cacheKey(packageId: string, version: string): string {
    return `${packageId.toLowerCase()}.${version.toLowerCase()}`.replace(/[^a-z0-9._-]/g, '_');
}
