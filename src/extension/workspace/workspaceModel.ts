import * as vscode from 'vscode';

import { parseVersion } from '../../shared/alVersion';
import { firstNonEmpty } from '../../shared/text';
import { parseAppJson } from '../core/appJson';
import { analyzeApp } from '../core/missingAnalysis';
import { requirementsFromAppJson } from '../core/model';
import { affectsAlSettings, readAlSettings, resolveCachePath } from '../services/alSettings';
import { Logger } from '../services/logger';
import { affectsSettings, readSettings } from '../services/settings';
import { APP_JSON, findAppJsonFiles } from './appDiscovery';
import { InstalledScanner } from './installedScanner';

import type { AppJson } from '../core/appJson';
import type { AppAnalysis, MissingItem } from '../core/missingAnalysis';
import type { InstalledApp, WorkspaceAppInfo } from '../core/model';

export interface WorkspaceApp {
    readonly key: string;
    readonly uri: vscode.Uri;
    readonly folder: vscode.Uri;
    readonly folderLabel: string;
    readonly appJson: AppJson | undefined;
    readonly error: string | undefined;
    readonly info: WorkspaceAppInfo | undefined;
    readonly cacheFolders: readonly vscode.Uri[];
    readonly country: string;
}

export interface CacheFolder {
    readonly key: string;
    readonly uri: vscode.Uri;
    readonly label: string;
    readonly installed: readonly InstalledApp[];
    readonly appKeys: readonly string[];
}

export interface MergedMissing {
    readonly item: MissingItem;
    readonly apps: readonly WorkspaceApp[];
}

const ALL_APPS = '';

export class WorkspaceModel implements vscode.Disposable {
    private appList: WorkspaceApp[] = [];
    private cacheMap = new Map<string, CacheFolder>();
    private analyses = new Map<string, AppAnalysis>();
    private readonly extraApps = new Set<string>();
    private readonly scanner = new InstalledScanner();
    private readonly changed = new vscode.EventEmitter<void>();
    private readonly subscriptions: vscode.Disposable[] = [];
    private cacheWatchers = new Map<string, vscode.Disposable>();
    private timer: ReturnType<typeof setTimeout> | undefined;
    private running: Promise<void> | undefined;
    private again = false;
    private ready = false;
    private isScanning = false;
    public readonly onDidChange = this.changed.event;

    public start(): void {
        const appJsonWatcher = vscode.workspace.createFileSystemWatcher(`**/${APP_JSON}`);
        this.subscriptions.push(
            this.changed,
            appJsonWatcher,
            appJsonWatcher.onDidCreate(() => this.scheduleRefresh()),
            appJsonWatcher.onDidDelete(() => this.scheduleRefresh()),
            appJsonWatcher.onDidChange(() => this.scheduleRefresh()),
            vscode.workspace.onDidChangeTextDocument((event) => {
                if (event.document.uri.path.toLowerCase().endsWith(`/${APP_JSON}`)) {
                    this.scheduleRefresh(800);
                }
            }),
            vscode.workspace.onDidChangeWorkspaceFolders(() => this.scheduleRefresh()),
            vscode.workspace.onDidChangeConfiguration((event) => {
                if (affectsSettings(event) || affectsAlSettings(event)) {
                    this.scheduleRefresh();
                }
            }),
        );
        this.scheduleRefresh(0);
    }

    public dispose(): void {
        if (this.timer) {
            clearTimeout(this.timer);
        }
        this.cacheWatchers.forEach(watcher => {
            watcher.dispose();
        });
        this.subscriptions.forEach(each => {
            each.dispose();
        });
    }

    public get apps(): readonly WorkspaceApp[] {
        return this.appList;
    }

    public get caches(): ReadonlyMap<string, CacheFolder> {
        return this.cacheMap;
    }

    public get scanning(): boolean {
        return this.isScanning;
    }

    public get isReady(): boolean {
        return this.ready;
    }

    public scheduleRefresh(delay = 300): void {
        if (this.timer) {
            clearTimeout(this.timer);
        }
        this.timer = setTimeout(() => {
            this.timer = undefined;
            void this.refresh();
        }, delay);
    }

    public refresh(): Promise<void> {
        if (this.running) {
            this.again = true;
            return this.running;
        }
        this.running = (async () => {
            do {
                this.again = false;
                await this.scan();
            } while (this.again);
        })().finally(() => {
            this.running = undefined;
        });
        return this.running;
    }

    public async includeApp(appJson: vscode.Uri): Promise<WorkspaceApp | undefined> {
        if (!this.appByKey(appJson.toString())) {
            this.extraApps.add(appJson.toString());
            await this.refresh();
        }
        return this.appByKey(appJson.toString());
    }

    public appByKey(key: string): WorkspaceApp | undefined {
        return this.appList.find(app => app.key === key);
    }

    public appsInScope(targetKey: string): WorkspaceApp[] {
        if (targetKey === ALL_APPS) {
            return [...this.appList];
        }
        const app = this.appByKey(targetKey);
        return app ? [app] : [...this.appList];
    }

    public analysis(appKey: string): AppAnalysis | undefined {
        return this.analyses.get(appKey);
    }

    public installedFor(apps: readonly WorkspaceApp[]): InstalledApp[] {
        const keys = new Set(apps.flatMap(app => app.cacheFolders.map(folder => folder.toString())));
        return [...this.cacheMap.values()].filter(cache => keys.has(cache.key)).flatMap(cache => cache.installed);
    }

    public missing(apps: readonly WorkspaceApp[]): MergedMissing[] {
        const merged = new Map<string, { item: MissingItem; apps: WorkspaceApp[] }>();
        for (const app of apps) {
            for (const item of this.analyses.get(app.key)?.missing ?? []) {
                const existing = merged.get(item.appId);
                if (!existing) {
                    merged.set(item.appId, { item, apps: [app] });
                    continue;
                }
                existing.apps.push(app);
                const higher = item.range.min && (!existing.item.range.min || compareMin(item, existing.item) > 0);
                existing.item = {
                    ...(higher ? item : existing.item),
                    requiredBy: [...existing.item.requiredBy, ...item.requiredBy],
                };
            }
        }
        return [...merged.values()].sort((a, b) => a.item.name.localeCompare(b.item.name));
    }

    public forgetFile(uri: vscode.Uri): void {
        this.scanner.forget(uri);
    }

    private async scan(): Promise<void> {
        this.isScanning = true;
        this.changed.fire();
        try {
            const settings = readSettings();
            const folders = vscode.workspace.workspaceFolders ?? [];
            const found = await findAppJsonFiles(folders, settings.searchDepth, settings.exclude);
            const uris = [...found];
            for (const extra of this.extraApps) {
                if (!uris.some(uri => uri.toString() === extra)) {
                    uris.push(vscode.Uri.parse(extra));
                }
            }
            const apps = await Promise.all(uris.map(uri => loadApp(uri)));

            const cacheUris = new Map<string, { uri: vscode.Uri; appKeys: string[] }>();
            for (const app of apps) {
                for (const folder of app.cacheFolders) {
                    const entry = cacheUris.get(folder.toString()) ?? { uri: folder, appKeys: [] };
                    entry.appKeys.push(app.key);
                    cacheUris.set(folder.toString(), entry);
                }
            }
            const caches = new Map<string, CacheFolder>();
            for (const [key, entry] of cacheUris) {
                caches.set(key, {
                    key,
                    uri: entry.uri,
                    label: vscode.workspace.asRelativePath(entry.uri, folders.length > 1),
                    installed: await this.scanner.scan(entry.uri),
                    appKeys: entry.appKeys,
                });
            }

            const infos = apps.flatMap(app => (app.info ? [app.info] : []));
            const analyses = new Map<string, AppAnalysis>();
            for (const app of apps) {
                if (!app.info) {
                    continue;
                }
                const keys = new Set(app.cacheFolders.map(folder => folder.toString()));
                const installed = [...caches.values()].filter(cache => keys.has(cache.key)).flatMap(cache => cache.installed);
                analyses.set(app.key, analyzeApp(app.info, installed, infos));
            }

            this.appList = apps;
            this.cacheMap = caches;
            this.analyses = analyses;
            this.updateCacheWatchers();
            this.ready = true;
        } catch (error: unknown) {
            Logger.error(`Scanning the workspace failed: ${error instanceof Error ? error.message : String(error)}`, error);
        } finally {
            this.isScanning = false;
            this.changed.fire();
        }
    }

    private updateCacheWatchers(): void {
        const wanted = new Set(this.cacheMap.keys());
        for (const [key, watcher] of this.cacheWatchers) {
            if (!wanted.has(key)) {
                watcher.dispose();
                this.cacheWatchers.delete(key);
            }
        }
        for (const cache of this.cacheMap.values()) {
            if (this.cacheWatchers.has(cache.key)) {
                continue;
            }
            const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(cache.uri, '*.app'));
            const refresh = (): void => this.scheduleRefresh(500);
            this.cacheWatchers.set(cache.key, vscode.Disposable.from(
                watcher,
                watcher.onDidCreate(refresh),
                watcher.onDidChange(refresh),
                watcher.onDidDelete(refresh),
            ));
        }
    }
}

async function loadApp(uri: vscode.Uri): Promise<WorkspaceApp> {
    const folder = vscode.Uri.joinPath(uri, '..');
    const settings = readSettings(folder);
    const al = readAlSettings(folder);
    const cacheFolders = al.packageCachePaths.map(path => resolveCachePath(folder, path));
    const country = firstNonEmpty(settings.countryRegion, al.symbolsCountryRegion).toUpperCase();
    const multiRoot = (vscode.workspace.workspaceFolders?.length ?? 0) > 1;
    const folderLabel = vscode.workspace.asRelativePath(folder, multiRoot);
    const base = { key: uri.toString(), uri, folder, folderLabel, cacheFolders, country };
    let text: string;
    try {
        const open = vscode.workspace.textDocuments.find(document => document.uri.toString() === uri.toString());
        text = open ? open.getText() : new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
    } catch (error: unknown) {
        return { ...base, appJson: undefined, info: undefined, error: error instanceof Error ? error.message : String(error) };
    }
    const parsed = parseAppJson(text);
    if (!parsed.ok) {
        return { ...base, appJson: undefined, info: undefined, error: parsed.error };
    }
    const app = parsed.app;
    return {
        ...base,
        appJson: app,
        error: undefined,
        info: {
            key: uri.toString(),
            appId: app.id,
            name: firstNonEmpty(app.name, folderLabel),
            publisher: app.publisher,
            version: parseVersion(app.version),
            versionText: app.version,
            requirements: requirementsFromAppJson(app, uri.toString()),
            cacheKeys: cacheFolders.map(each => each.toString()),
        },
    };
}

function compareMin(a: MissingItem, b: MissingItem): number {
    const left = a.range.min;
    const right = b.range.min;
    if (!left || !right) {
        return left ? 1 : right ? -1 : 0;
    }
    return left.major - right.major || left.minor - right.minor || left.build - right.build || left.revision - right.revision;
}
