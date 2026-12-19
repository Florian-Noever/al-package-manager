import * as vscode from 'vscode';

import { compareVersions, compareVersionTexts, formatVersion, parseVersion } from '../../shared/alVersion';
import { mapWithConcurrency } from '../../shared/concurrency';
import { Tab } from '../../shared/dto';
import { ExtensionMessageType } from '../../shared/messages';
import { PackageKind, fullAppIdFor, isGuid, normalizeAppId, parsePackageId } from '../../shared/packageId';
import { atLeast, formatRange } from '../../shared/versionRange';
import { businessCentralLabel, fitsTarget, requiredApplication, requirementLabel, targetFor } from '../core/compatibility';
import { ConsolidateKind, consolidationGroups } from '../core/consolidate';
import { chooseVariant } from '../core/resolver';
import { ALL_COUNTRIES, KindFilter, SearchIndex, SearchSort, displayVariant } from '../core/searchIndex';
import { DependencyVersionSetting, VersionBehaviour, behaviourFor, selectVersion } from '../core/versionPolicy';
import { describeError } from '../feeds/http';
import { readAppFile } from '../formats/appFile';
import { readNupkg } from '../formats/nupkg';
import { applyAppJsonChange } from '../operations/packageOperations';
import { readAlSettings } from '../services/alSettings';
import { Logger } from '../services/logger';
import { readSettings } from '../services/settings';
import { changeSourceSetting, sourceSettings, testConnection } from '../sources/sourceEditor';
import { writeLockFiles } from '../workspace/lockFiles';
import { installedByApp, referencesByApp, toAppDto, toInstalledRows, toManifestDto, toMissingRows, toPackageRow } from './mapping';

import type { OperationRunner } from './operationRunner';
import type { AlVersion } from '../../shared/alVersion';
import type { ViewHandle, ViewHub } from './viewHub';
import type {
    DetailsDto,
    HostStateDto,
    IconDto,
    IconRequestDto,
    OptionsDto,
    SearchRequestDto,
    SourceDto,
    UpdateRowDto,
    VersionDto,
} from '../../shared/dto';
import type { NavigatePayload, WebviewMessage } from '../../shared/messages';
import type { CredentialService } from '../auth/credentialService';
import type { CatalogService } from '../catalog/catalogService';
import type { AppJsonChange } from '../core/appJsonEdit';
import type { BusinessCentralTarget } from '../core/compatibility';
import type { CandidatePackage, CandidateVersion, PackageDependencyInfo } from '../core/resolver';
import type { StoreResolver } from '../feeds/storeResolver';
import type { IndexedPackage, PackageVariant, SearchHit } from '../core/searchIndex';
import type { SourcePackageCatalog } from '../feeds/packageCatalog';
import type { GlobalPackageCache } from '../operations/globalCache';
import type { OperationOptions, OperationSummary, PackageOperations } from '../operations/packageOperations';
import type { Provenance } from '../operations/provenance';
import type { SourceRegistry } from '../sources/sourceRegistry';
import type { ActiveAppTracker } from '../workspace/activeAppTracker';
import type { WorkspaceApp, WorkspaceModel } from '../workspace/workspaceModel';

export const AUTO_TARGET = '';
export const ALL_TARGET = '*';
const TARGET_KEY = 'alpm.targetApp';

export interface ControllerDeps {
    readonly context: vscode.ExtensionContext;
    readonly model: WorkspaceModel;
    readonly tracker: ActiveAppTracker;
    readonly registry: SourceRegistry;
    readonly catalogs: CatalogService;
    readonly credentials: CredentialService;
    readonly operations: PackageOperations;
    readonly cache: GlobalPackageCache;
    readonly provenance: Provenance;
    readonly hub: ViewHub;
    readonly runner: OperationRunner;
    readonly store: Pick<StoreResolver, 'cached' | 'resolve' | 'listing' | 'feedOnly'>;
}

export class ManagerController implements vscode.Disposable {
    private readonly deps: ControllerDeps;
    private targetKey: string;
    private updates: UpdateRowDto[] = [];
    private updatesWereChecked = false;
    private checkingUpdates = false;
    private catalog: SourcePackageCatalog;
    private readonly liveItems = new Map<string, IndexedPackage>();
    private pushTimer: ReturnType<typeof setTimeout> | undefined;
    private readonly subscriptions: vscode.Disposable[];
    private readonly statusChanged = new vscode.EventEmitter<number>();
    public readonly onDidChangeMissing = this.statusChanged.event;

    public constructor(deps: ControllerDeps) {
        this.deps = deps;
        this.targetKey = deps.context.workspaceState.get(TARGET_KEY, AUTO_TARGET);
        this.catalog = deps.operations.catalog();
        this.subscriptions = [
            this.statusChanged,
            deps.model.onDidChange(() => this.schedulePush()),
            deps.tracker.onDidChange(() => {
                if (this.targetKey === AUTO_TARGET) {
                    this.schedulePush();
                }
            }),
            deps.catalogs.onDidChange(() => this.schedulePush()),
            deps.credentials.onDidChange(() => this.schedulePush()),
            deps.registry.onDidChange(() => {
                this.catalog = deps.operations.catalog();
                this.liveItems.clear();
                void deps.catalogs.ensureLoaded();
                this.schedulePush();
            }),
        ];
        deps.hub.setListener((message, view) => this.handle(message, view));
    }

    public dispose(): void {
        if (this.pushTimer) {
            clearTimeout(this.pushTimer);
        }
        this.subscriptions.forEach(each => {
            each.dispose();
        });
    }

    public get target(): string {
        return this.targetKey;
    }

    public get availableUpdates(): readonly UpdateRowDto[] {
        return this.updates;
    }

    public get updatesChecked(): boolean {
        return this.updatesWereChecked;
    }

    public async updateWithChoice(appId: string): Promise<void> {
        const row = this.updates.find(each => each.appId === appId);
        if (!row) {
            return;
        }
        const cacheOnly = { label: 'Update the package cache', raise: false };
        const raise = { label: `Also raise the version in app.json to ${row.availableVersion}`, raise: true };
        const pick = await vscode.window.showQuickPick(row.referenced ? [cacheOnly, raise] : [cacheOnly], { title: `Update ${row.name} to ${row.availableVersion}` });
        if (pick) {
            await this.update([row.key], pick.raise);
        }
    }

    public scopeApps(): WorkspaceApp[] {
        const { model, tracker } = this.deps;
        if (this.targetKey === ALL_TARGET) {
            return [...model.apps];
        }
        if (this.targetKey !== AUTO_TARGET) {
            const app = model.appByKey(this.targetKey);
            if (app) {
                return [app];
            }
        }
        const active = tracker.knownApp(model);
        return active ? [active] : [...model.apps];
    }

    public missingCount(): number {
        return this.deps.model.missing(this.deps.model.apps).length;
    }

    public schedulePush(): void {
        if (this.pushTimer) {
            clearTimeout(this.pushTimer);
        }
        this.pushTimer = setTimeout(() => {
            this.pushTimer = undefined;
            this.push();
        }, 120);
    }

    public push(view?: ViewHandle): void {
        const apps = this.scopeApps();
        const send = view ? (message: Parameters<ViewHub['broadcast']>[0]) => this.deps.hub.post(view, message) : (message: Parameters<ViewHub['broadcast']>[0]) => this.deps.hub.broadcast(message);
        send({ type: ExtensionMessageType.state, payload: this.buildState(apps) });
        send({ type: ExtensionMessageType.installed, payload: { rows: toInstalledRows(apps, this.deps.model, this.deps.provenance, this.updates) } });
        send({ type: ExtensionMessageType.missing, payload: { rows: toMissingRows(this.deps.model.missing(apps)) } });
        send({ type: ExtensionMessageType.updates, payload: { rows: this.updates, checked: this.updatesWereChecked } });
        send({ type: ExtensionMessageType.consolidate, payload: { rows: this.consolidation() } });
        this.statusChanged.fire(this.missingCount());
    }

    public resetIcons(): void {
        this.deps.hub.broadcast({ type: ExtensionMessageType.icons, payload: { icons: {}, reset: true } });
    }

    public navigate(payload: NavigatePayload): void {
        this.deps.hub.broadcast({ type: ExtensionMessageType.navigate, payload });
    }

    public setTarget(appKey: string): void {
        this.targetKey = appKey;
        void this.deps.context.workspaceState.update(TARGET_KEY, appKey);
        this.updates = [];
        this.updatesWereChecked = false;
        this.push();
    }

    public async handle(message: WebviewMessage, view: ViewHandle): Promise<void> {
        switch (message.type) {
            case 'ready':
                this.push(view);
                void this.deps.catalogs.ensureLoaded();
                return;
            case 'search':
                await this.search(view, message.requestId, message.request);
                return;
            case 'select':
                await this.select(view, message.key, message.packageId, message.version);
                return;
            case 'loadManifest':
                await this.loadManifest(view, message.key, message.packageId, message.version);
                return;
            case 'install':
                await this.installOrDownload(true, message.packageId, message.version, message.options);
                return;
            case 'download':
                await this.installOrDownload(false, message.packageId, message.version, message.options);
                return;
            case 'remove':
                await this.removeFiles(message.fileKeys);
                return;
            case 'removeReference':
                await this.removeReference(message.appKey, message.appId);
                return;
            case 'restore':
                await this.restore(message.appIds);
                return;
            case 'update':
                await this.update(message.keys, message.raiseReferences);
                return;
            case 'checkUpdates':
                await this.checkUpdates();
                return;
            case 'setTarget':
                this.setTarget(message.appKey);
                return;
            case 'setCountry':
                await this.saveCountry(message.country);
                return;
            case 'refresh':
                await this.refresh();
                return;
            case 'openExternal':
                await vscode.env.openExternal(vscode.Uri.parse(message.url));
                return;
            case 'reveal':
                await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.parse(message.fileKey));
                return;
            case 'manageSources':
                await vscode.commands.executeCommand('workbench.action.openSettings', 'alpm.feeds');
                return;
            case 'signIn':
                await this.signIn(message.sourceId);
                return;
            case 'openInEditor':
                await vscode.commands.executeCommand('alpm.open');
                return;
            case 'cancel':
                this.deps.runner.cancel(message.operationId);
                return;
            case 'icons':
                await this.sendIcons(view, message.apps);
                return;
            case 'changeSource':
                await changeSourceSetting(message.list, message.index, message.change);
                return;
            case 'addSource':
                await vscode.commands.executeCommand('alpm.addSource');
                return;
            case 'resetSources':
                await vscode.commands.executeCommand('alpm.resetSources');
                return;
            case 'testSource':
                await this.testSource(view, message.sourceId);
                return;
            case 'signOut':
                await this.signOutOf(message.sourceId);
                return;
            case 'align':
                await this.align(message.key, message.version);
        }
    }

    private async sendIcons(view: ViewHandle, apps: readonly IconRequestDto[]): Promise<void> {
        const post = (icons: ReadonlyMap<string, IconDto | null>): void => {
            if (icons.size > 0) {
                this.deps.hub.post(view, { type: ExtensionMessageType.icons, payload: { icons: Object.fromEntries(icons) } });
            }
        };
        if (!readSettings().appSourceLookup) {
            post(await this.deps.store.feedOnly(apps));
            return;
        }
        const cached = await this.deps.store.cached(apps);
        post(cached);
        const unknown = apps.filter(app => !cached.has(normalizeAppId(app.appId)));
        if (unknown.length === 0) {
            return;
        }
        const resolved = await this.deps.store.resolve(unknown);
        if (readSettings().appSourceLookup) {
            post(resolved);
        }
    }

    private async sendListing(view: ViewHandle, appId: string, publisher: string): Promise<void> {
        if (!readSettings().appSourceLookup || !isGuid(appId)) {
            return;
        }
        const listing = await this.deps.store.listing({ appId, publisher });
        this.deps.hub.post(view, { type: ExtensionMessageType.listing, payload: { appId: normalizeAppId(appId), listing: listing ?? null } });
    }

    public async restore(appIds?: readonly string[], scope: readonly WorkspaceApp[] = this.scopeApps()): Promise<void> {
        const apps = await this.withCountry(scope.filter(app => app.appJson));
        if (!apps || apps.length === 0) {
            return;
        }
        const summary = await this.deps.operations.restore(apps, this.defaultOptions(), appIds);
        await this.finish(summary, 'Restore');
    }

    public async refresh(): Promise<void> {
        this.updates = [];
        this.updatesWereChecked = false;
        this.liveItems.clear();
        this.catalog = this.deps.operations.catalog();
        await Promise.all([this.deps.model.refresh(), this.deps.catalogs.ensureLoaded(true)]);
    }

    public async updateAll(): Promise<void> {
        await this.checkUpdates();
        if (this.updates.length === 0) {
            void vscode.window.showInformationMessage('All packages are up to date.');
            return;
        }
        await this.update(this.updates.map(row => row.key), false);
    }

    public async removeOldVersions(): Promise<void> {
        const installed = this.deps.model.installedFor(this.scopeApps());
        const byFolderAndApp = new Map<string, typeof installed>();
        for (const app of installed.filter(each => each.appId !== '')) {
            const key = `${app.cacheKey}|${app.appId}`;
            byFolderAndApp.set(key, [...byFolderAndApp.get(key) ?? [], app]);
        }
        const older = [...byFolderAndApp.values()].flatMap(group => [...group].sort((a, b) => compareVersions(b.version, a.version)).slice(1));
        if (older.length === 0) {
            void vscode.window.showInformationMessage('The package cache holds only one version of each app.');
            return;
        }
        const remove = 'Remove';
        const choice = await vscode.window.showWarningMessage(
            `Remove ${older.length} older package version${older.length === 1 ? '' : 's'}?`,
            { modal: true, detail: older.map(app => app.fileName).join('\n') },
            remove,
        );
        if (choice === remove) {
            await this.finish(await this.deps.operations.removeFiles(older), 'Remove');
        }
    }

    public async signIn(sourceId?: string): Promise<void> {
        const sources = this.deps.registry.all().filter(source => source.descriptor.authentication);
        const source = sourceId
            ? this.deps.registry.get(sourceId)
            : (await vscode.window.showQuickPick(sources.map(each => ({ label: each.descriptor.name, description: each.descriptor.url, source: each })), { title: 'Sign in to which package source?' }))?.source;
        if (!source) {
            if (!sourceId && sources.length === 0) {
                void vscode.window.showInformationMessage('No private package sources are configured. Add one in the alpm.feeds.private setting.');
            }
            return;
        }
        if (await this.deps.credentials.signIn(source.descriptor)) {
            this.catalog = this.deps.operations.catalog();
            await this.deps.catalogs.ensureLoaded();
        }
    }

    private consolidation(): ReturnType<typeof consolidationGroups> {
        return consolidationGroups(this.deps.model.apps.flatMap(app => (app.appJson ? [{ key: app.key, appJson: app.appJson }] : [])));
    }

    private async align(key: string, version: string): Promise<void> {
        const group = this.consolidation().find(each => each.key === key);
        if (!group) {
            return;
        }
        let changed = 0;
        for (const reference of group.references.filter(each => compareVersionTexts(each.version, version) !== 0)) {
            const app = this.deps.model.appByKey(reference.appKey);
            if (!app) {
                continue;
            }
            const change: AppJsonChange = group.kind === ConsolidateKind.dependency
                ? { kind: 'dependency', dependency: { id: group.appId ?? key, name: group.name, publisher: group.publisher, version } }
                : { kind: group.kind, version };
            if (await applyAppJsonChange(app, change, readSettings(app.folder).saveAppJson)) {
                changed++;
            }
        }
        await this.deps.model.refresh();
        const restore = 'Restore';
        const missing = this.missingCount();
        const choice = await vscode.window.showInformationMessage(
            `${group.name} is now ${version} in ${changed} more ${changed === 1 ? 'app' : 'apps'}.`,
            ...(missing > 0 ? [restore] : []),
        );
        if (choice === restore) {
            await this.restore(undefined, this.deps.model.apps);
        }
    }

    private async testSource(view: ViewHandle, sourceId: string): Promise<void> {
        const source = this.deps.registry.get(sourceId);
        if (!source) {
            return;
        }
        this.deps.hub.post(view, { type: ExtensionMessageType.sourceTest, payload: { sourceId, state: 'testing', message: 'Testing…' } });
        this.deps.hub.post(view, { type: ExtensionMessageType.sourceTest, payload: await testConnection(source) });
    }

    private async signOutOf(sourceId: string): Promise<void> {
        const source = this.deps.registry.get(sourceId);
        if (source?.descriptor.authentication) {
            await this.deps.credentials.signOut(source.descriptor);
            this.push();
        }
    }

    public async signOut(): Promise<void> {
        const sources = this.deps.registry.all().filter(source => source.descriptor.authentication);
        const pick = await vscode.window.showQuickPick(sources.map(each => ({ label: each.descriptor.name, description: each.descriptor.url, source: each })), { title: 'Sign out of which package source?' });
        if (pick) {
            await this.deps.credentials.signOut(pick.source.descriptor);
        }
    }

    private buildState(apps: readonly WorkspaceApp[]): HostStateDto {
        const { model, registry, catalogs, tracker } = this.deps;
        const settings = readSettings(apps[0]?.folder);
        const sources: SourceDto[] = registry.all().map((source) => {
            const state = catalogs.state(source.id);
            return {
                id: source.id,
                name: source.descriptor.name,
                url: source.descriptor.url,
                kind: source.descriptor.kind,
                authentication: source.descriptor.authentication,
                browse: source.descriptor.browse,
                restore: source.descriptor.restore,
                status: state.status,
                packageCount: state.count,
                fetchedAt: state.fetchedAt,
                message: state.message,
            };
        });
        return {
            sources,
            sourceSettings: sourceSettings(registry),
            apps: model.apps.map(app => toAppDto(app, model.analysis(app.key)?.missing.length ?? 0)),
            targetAppKey: this.targetKey,
            activeAppKey: tracker.knownApp(model)?.key,
            counts: {
                installed: model.installedFor(apps).length,
                missing: model.missing(apps).length,
                updates: this.updates.length,
                consolidate: this.consolidation().length,
            },
            countries: ['W1', ...catalogs.getIndex().countries()],
            country: this.scopeCountry(apps),
            includePrerelease: settings.includePrerelease,
            options: this.defaultOptionsDto(apps),
            scanning: model.scanning,
            checkingUpdates: this.checkingUpdates,
        };
    }

    private scopeCountry(apps: readonly WorkspaceApp[] = this.scopeApps()): string {
        return apps.find(app => app.country !== '')?.country ?? '';
    }

    private defaultOptionsDto(apps: readonly WorkspaceApp[] = this.scopeApps()): OptionsDto {
        const settings = readSettings(apps[0]?.folder);
        return {
            includeDependencies: settings.includeDependencies,
            preferSource: settings.preferSource,
            dependencyVersion: settings.dependencyVersion,
            replaceOtherVersions: settings.replaceOtherVersions,
        };
    }

    private defaultOptions(): OperationOptions {
        return toOperationOptions(this.defaultOptionsDto());
    }

    private async search(view: ViewHandle, requestId: number, request: SearchRequestDto): Promise<void> {
        void this.deps.catalogs.ensureLoaded();
        const apps = this.scopeApps();
        const installed = installedByApp(this.deps.model.installedFor(apps));
        const references = referencesByApp(apps);
        const index = this.deps.catalogs.getIndex();
        const query = {
            text: request.text,
            ...(request.sourceId ? { sourceIds: [request.sourceId] } : {}),
            publishers: request.publishers,
            country: request.country || ALL_COUNTRIES,
            kind: Object.values(KindFilter).includes(request.kind as KindFilter) ? request.kind as KindFilter : KindFilter.any,
            hideTests: request.hideTests,
            sort: Object.values(SearchSort).includes(request.sort as SearchSort) ? request.sort as SearchSort : SearchSort.relevance,
            skip: 0,
            take: Number.MAX_SAFE_INTEGER,
        };
        const result = index.search(query);
        let hits: SearchHit[] = [...result.hits];
        const partial = this.deps.catalogs.isPartial();
        if (partial && request.text.trim() !== '') {
            const live = new SearchIndex(await this.deps.catalogs.liveSearch(request.text));
            const known = new Set(hits.map(hit => hit.item.key));
            for (const hit of live.search({ ...query, text: '' }).hits) {
                if (!known.has(hit.item.key) && !index.get(hit.item.key)) {
                    this.liveItems.set(hit.item.key, hit.item);
                    hits.push(hit);
                }
            }
        }
        if (request.hideInstalled) {
            hits = hits.filter(hit => !hit.item.appId || !installed.has(hit.item.appId));
        }
        const rows = hits.slice(request.skip, request.skip + request.take).map(hit => toPackageRow(hit, {
            installed,
            references,
            sourceName: id => this.deps.registry.nameOf(id),
        }));
        this.deps.hub.post(view, {
            type: ExtensionMessageType.searchResults,
            payload: { requestId, total: hits.length, skip: request.skip, rows, publishers: result.publishers.slice(0, 500), partial },
        });
    }

    private findItem(key: string): IndexedPackage | undefined {
        return this.deps.catalogs.getIndex().get(key) ?? this.liveItems.get(key) ?? this.itemFromInstalled(key);
    }

    private itemFromInstalled(key: string): IndexedPackage | undefined {
        const installed = this.deps.model.installedFor(this.deps.model.apps).find(app => app.appId === key);
        const missing = this.deps.model.missing(this.deps.model.apps).find(entry => entry.item.appId === key)?.item;
        const name = installed?.name ?? missing?.name;
        if (!name) {
            return undefined;
        }
        return {
            key,
            appId: key,
            title: name,
            publisher: installed?.publisher ?? missing?.publisher ?? '',
            description: '',
            iconUrl: undefined,
            projectUrl: undefined,
            variants: [],
            sourceIds: [],
            countries: [],
            isTest: false,
        };
    }

    private async variantsFor(item: IndexedPackage): Promise<PackageVariant[]> {
        if (item.variants.length > 0 || !item.appId) {
            return [...item.variants];
        }
        const candidates = await this.catalog.candidates(item.appId);
        return candidates.map(candidate => ({
            packageId: candidate.packageId,
            country: candidate.parsed.country,
            kind: candidate.parsed.kind,
            sourceIds: candidate.sourceIds,
            latestVersion: '',
            versionCount: 0,
        }));
    }

    private async select(view: ViewHandle, key: string, packageId?: string, versionText?: string): Promise<void> {
        const item = this.findItem(key);
        if (!item) {
            return;
        }
        const apps = this.scopeApps();
        const country = this.scopeCountry(apps);
        const variants = await this.variantsFor(item);
        const variant = (packageId ? variants.find(each => each.packageId.toLowerCase() === packageId.toLowerCase()) : undefined)
            ?? displayVariant({ ...item, variants }, country || ALL_COUNTRIES, KindFilter.symbols)
            ?? displayVariant({ ...item, variants }, country || ALL_COUNTRIES)
            ?? variants[0];
        const installedFiles = this.deps.model.installedFor(this.deps.model.apps).filter(app => item.appId && app.appId === item.appId);
        const references = this.deps.model.apps.flatMap((app) => {
            const reference = app.appJson?.dependencies.find(dependency => dependency.id === item.appId);
            return reference ? [{ appKey: app.key, appName: app.appJson?.name ?? app.folderLabel, version: reference.version }] : [];
        });
        const base: DetailsDto = {
            key,
            title: item.title,
            publisher: item.publisher,
            description: item.description,
            appId: item.appId,
            packageId: variant?.packageId ?? '',
            variants: variants.map(each => ({
                packageId: each.packageId,
                country: each.country,
                kind: each.kind,
                sources: each.sourceIds.map(id => this.deps.registry.nameOf(id)),
            })),
            versions: undefined,
            selectedVersion: versionText,
            target: undefined,
            dependencies: undefined,
            published: undefined,
            installed: installedFiles.map(file => ({
                version: file.versionText,
                cacheFolder: this.deps.model.caches.get(file.cacheKey)?.label ?? '',
                fileName: file.fileName,
                fileKey: file.key,
                hasSource: file.hasSource,
            })),
            references,
            manifest: undefined,
            manifestState: 'none',
            fullAppPackageId: undefined,
            sources: variant ? variant.sourceIds.map(id => this.deps.registry.nameOf(id)) : [],
            error: variant ? undefined : 'No package source offers this app.',
        };
        this.postDetails(view, base);
        if (item.appId) {
            void this.sendListing(view, item.appId, item.publisher);
        }
        if (!variant) {
            return;
        }
        const candidate: CandidatePackage = { packageId: variant.packageId, parsed: parsePackageId(variant.packageId), sourceIds: variant.sourceIds };
        const target = this.compatibilityTarget(apps);
        let versions: readonly CandidateVersion[];
        let requirements: ReadonlyMap<string, readonly PackageDependencyInfo[]>;
        try {
            [versions, requirements] = await Promise.all([this.catalog.versions(candidate), this.versionRequirements(candidate, target)]);
        } catch (error: unknown) {
            this.postDetails(view, { ...base, versions: [], error: describeError(error) });
            return;
        }
        const requiredBy = (version: CandidateVersion) => requiredApplication(candidate.packageId, version, requirements.get(formatVersion(version)));
        const fits = (version: CandidateVersion): boolean => fitsTarget(requiredBy(version), target);
        const stable = versions.filter(version => version.prerelease === '');
        const latest = stable.at(-1) ?? versions.at(-1);
        const newestFitting = stable.filter(fits).at(-1);
        const installedVersion = installedFiles.map(file => file.versionText).sort(compareVersionTexts).at(-1);
        const referencedVersion = references.map(reference => reference.version).sort(compareVersionTexts).at(-1);
        const selected = (versionText ? versions.find(version => compareVersionTexts(version.text, versionText) === 0) : undefined) ?? newestFitting ?? latest;
        const versionDtos: VersionDto[] = [...versions].reverse().map((version) => {
            const required = requiredBy(version);
            const requires = target && required && !fitsTarget(required, target) ? `BC ${requirementLabel(required, target)}` : undefined;
            return {
                version: formatVersion(version),
                text: version.text,
                sources: version.sourceIds.map(id => this.deps.registry.nameOf(id)),
                requires,
                tags: [
                    ...(version === latest ? ['latest'] : []),
                    ...(installedVersion && compareVersionTexts(version.text, installedVersion) === 0 ? ['installed'] : []),
                    ...(referencedVersion && compareVersionTexts(version.text, referencedVersion) === 0 ? ['in app.json'] : []),
                    ...(version.prerelease !== '' ? ['prerelease'] : []),
                    ...(requires ? [`needs ${requires}`] : []),
                ],
            };
        });
        let details: DetailsDto = {
            ...base,
            versions: versionDtos,
            selectedVersion: selected?.text,
            target: target ? { apps: target.apps, businessCentral: businessCentralLabel(target.application, target.enforceMinor) } : undefined,
        };
        this.postDetails(view, details);
        if (!selected) {
            return;
        }

        const [dependencies, fullAppPackageId, manifest] = await Promise.all([
            this.catalog.dependencies(candidate, selected).catch(() => []),
            this.fullAppFor(item, candidate, selected),
            this.cachedManifest(candidate, selected, installedFiles),
        ]);
        details = {
            ...details,
            dependencies: dependencies.map((dependency) => {
                const parsed = parsePackageId(dependency.packageId);
                return { packageId: dependency.packageId, key: parsed.appId, name: parsed.name || dependency.packageId, range: formatRange(dependency.range) };
            }),
            fullAppPackageId,
            manifest,
            manifestState: manifest ? 'loaded' : 'none',
        };
        this.postDetails(view, details);
    }

    private async fullAppFor(item: IndexedPackage, candidate: CandidatePackage, version: CandidateVersion): Promise<string | undefined> {
        if (candidate.parsed.kind !== PackageKind.symbols || !item.appId) {
            return undefined;
        }
        const fullId = fullAppIdFor(candidate.packageId)?.toLowerCase();
        try {
            const full = (await this.catalog.candidates(item.appId)).find(each => each.packageId.toLowerCase() === fullId);
            if (!full) {
                return undefined;
            }
            const versions = await this.catalog.versions(full);
            return versions.some(each => compareVersionTexts(each.text, version.text) === 0) ? full.packageId : undefined;
        } catch {
            return undefined;
        }
    }

    private async cachedManifest(candidate: CandidatePackage, version: CandidateVersion, installedFiles: readonly { versionText: string; key: string }[]): Promise<DetailsDto['manifest']> {
        try {
            const file = installedFiles.find(each => compareVersionTexts(each.versionText, version.text) === 0);
            if (file) {
                return toManifestDto(readAppFile(await vscode.workspace.fs.readFile(vscode.Uri.parse(file.key)), { includeLogo: true }));
            }
            const cached = await this.deps.cache.get(candidate.packageId, version.text);
            if (cached) {
                const content = readNupkg(cached);
                return content.appBytes ? toManifestDto(readAppFile(content.appBytes, { includeLogo: true })) : undefined;
            }
        } catch (error: unknown) {
            Logger.debug(`No manifest for ${candidate.packageId}: ${describeError(error)}`);
        }
        return undefined;
    }

    private async loadManifest(view: ViewHandle, key: string, packageId: string, versionText: string): Promise<void> {
        const parsed = parsePackageId(packageId);
        const candidate: CandidatePackage = parsed.appId
            ? (await this.catalog.candidates(parsed.appId)).find(each => each.packageId.toLowerCase() === packageId.toLowerCase())
                ?? { packageId, parsed, sourceIds: this.deps.registry.all().map(source => source.id) }
            : { packageId, parsed, sourceIds: this.deps.registry.all().map(source => source.id) };
        const version = (await this.catalog.versions(candidate)).find(each => compareVersionTexts(each.text, versionText) === 0);
        if (!version) {
            return;
        }
        await this.deps.runner.run(`Loading details of ${parsed.name}`, async (context) => {
            if (!await this.deps.cache.get(packageId, version.text)) {
                const { bytes } = await this.catalog.download(candidate, version, { signal: context.signal });
                await this.deps.cache.put(packageId, version.text, bytes);
            }
        });
        await this.select(view, key, packageId, versionText);
    }

    private postDetails(view: ViewHandle, details: DetailsDto): void {
        this.deps.hub.post(view, { type: ExtensionMessageType.details, payload: details });
    }

    private async installOrDownload(install: boolean, packageId: string, versionText: string, options: OptionsDto): Promise<void> {
        const verb = install ? 'Install' : 'Download';
        const targets = await this.withCountry(await this.targetsFor(verb) ?? []);
        if (!targets || targets.length === 0) {
            return;
        }
        const version = await this.compatibleChoice(verb, packageId, versionText, targets);
        if (!version) {
            return;
        }
        const operationOptions = toOperationOptions(options);
        const summary = install
            ? await this.deps.operations.install(packageId, version, targets, operationOptions)
            : await this.deps.operations.download(packageId, version, targets, operationOptions);
        await this.finish(summary, verb);
    }

    private compatibilityTarget(apps: readonly WorkspaceApp[]): BusinessCentralTarget | undefined {
        const targets = apps.flatMap(app => (app.appJson ? [{ name: app.appJson.name, application: app.appJson.application, platform: app.appJson.platform }] : []));
        return targetFor(targets, readAlSettings().enforceMinorVersion);
    }

    private versionRequirements(candidate: CandidatePackage, target: BusinessCentralTarget | undefined): Promise<ReadonlyMap<string, readonly PackageDependencyInfo[]>> {
        if (!target || candidate.parsed.publisher.toLowerCase() === 'microsoft') {
            return Promise.resolve(new Map());
        }
        return this.catalog.dependenciesByVersion(candidate).catch(() => new Map());
    }

    private async compatibleChoice(verb: string, packageId: string, versionText: string, targets: readonly WorkspaceApp[]): Promise<string | undefined> {
        const target = this.compatibilityTarget(targets);
        const parsed = parsePackageId(packageId);
        const chosen = parseVersion(versionText);
        if (!target || !parsed.appId || !chosen) {
            return versionText;
        }
        const candidate = (await this.catalog.candidates(parsed.appId).catch(() => [])).find(each => each.packageId.toLowerCase() === packageId.toLowerCase());
        if (!candidate) {
            return versionText;
        }
        const [versions, requirements] = await Promise.all([this.catalog.versions(candidate).catch(() => []), this.versionRequirements(candidate, target)]);
        const requiredBy = (version: AlVersion) => requiredApplication(packageId, version, requirements.get(formatVersion(version)));
        const required = requiredBy(chosen);
        if (!required || fitsTarget(required, target)) {
            return versionText;
        }
        const alternative = versions.filter(version => version.prerelease === '' && fitsTarget(requiredBy(version), target)).at(-1);
        const name = this.findItem(parsed.appId)?.title ?? parsed.name;
        const appList = target.apps.join(', ');
        const needs = requirementLabel(required, target);
        const useAlternative = alternative ? `Use ${alternative.text}` : undefined;
        const anyway = `${verb} Anyway`;
        const choice = await vscode.window.showWarningMessage(
            `${name} ${versionText} needs Business Central ${needs}, but ${appList} ${target.apps.length === 1 ? 'targets' : 'target'} Business Central ${businessCentralLabel(target.application, target.enforceMinor)}.`,
            {
                modal: true,
                detail: `Its dependencies would put Business Central ${needs} symbols into the package cache.${alternative ? ` ${alternative.text} is the newest version for your Business Central version.` : ''}`,
            },
            ...(useAlternative ? [useAlternative] : []),
            anyway,
        );
        if (choice === anyway) {
            return versionText;
        }
        return choice !== undefined && alternative ? alternative.text : undefined;
    }

    private async targetsFor(verb: string): Promise<WorkspaceApp[] | undefined> {
        const { model, tracker } = this.deps;
        const apps = model.apps.filter(app => app.appJson);
        if (apps.length === 0) {
            void vscode.window.showWarningMessage('No app.json was found in the workspace. Check the alpm.appJson.searchDepth setting.');
            return undefined;
        }
        if (this.targetKey !== AUTO_TARGET && this.targetKey !== ALL_TARGET) {
            const app = model.appByKey(this.targetKey);
            if (app?.appJson) {
                return [app];
            }
        }
        if (this.targetKey === AUTO_TARGET) {
            const active = await tracker.resolve(model);
            if (active?.appJson) {
                return [active];
            }
        }
        if (apps.length === 1) {
            return apps;
        }
        const picks = await vscode.window.showQuickPick(apps.map(app => ({
            label: app.appJson?.name ?? app.folderLabel,
            description: `${app.appJson?.publisher ?? ''} · ${app.folderLabel}`,
            app,
        })), { canPickMany: true, title: `${verb} for which apps?`, placeHolder: 'No app.json is active. Pick one or more apps.' });
        return picks && picks.length > 0 ? picks.map(pick => pick.app) : undefined;
    }

    private async withCountry(apps: readonly WorkspaceApp[]): Promise<WorkspaceApp[] | undefined> {
        if (apps.length === 0) {
            return [];
        }
        if (apps.every(app => app.country !== '')) {
            return [...apps];
        }
        const countries = ['W1', ...this.deps.catalogs.getIndex().countries()];
        const pick = await vscode.window.showQuickPick(countries.map(country => ({
            label: country,
            description: country === 'W1' ? 'worldwide' : undefined,
        })), {
            title: 'Which country/region do the Microsoft symbol packages need to match?',
            placeHolder: 'Saved to al.symbolsCountryRegion in the workspace settings',
        });
        if (!pick) {
            return undefined;
        }
        await this.saveCountry(pick.label);
        await this.deps.model.refresh();
        return apps.map(app => this.deps.model.appByKey(app.key) ?? app);
    }

    private async saveCountry(country: string): Promise<void> {
        const value = country.toLowerCase();
        try {
            await vscode.workspace.getConfiguration('al').update('symbolsCountryRegion', value, vscode.ConfigurationTarget.Workspace);
        } catch {
            await vscode.workspace.getConfiguration('alpm').update('countryRegion', value, vscode.ConfigurationTarget.Workspace);
        }
    }

    private async removeFiles(fileKeys: readonly string[]): Promise<void> {
        const files = this.deps.model.installedFor(this.deps.model.apps).filter(app => fileKeys.includes(app.key));
        if (files.length === 0) {
            return;
        }
        const remove = 'Remove';
        const choice = await vscode.window.showWarningMessage(
            files.length === 1 ? `Remove ${files[0]?.fileName} from the package cache?` : `Remove ${files.length} packages from the package cache?`,
            { modal: true, ...(files.length > 1 ? { detail: files.map(file => file.fileName).join('\n') } : {}) },
            remove,
        );
        if (choice === remove) {
            await this.finish(await this.deps.operations.removeFiles(files), 'Remove');
        }
    }

    private async removeReference(appKey: string, appId: string): Promise<void> {
        const app = this.deps.model.appByKey(appKey);
        const dependency = app?.appJson?.dependencies.find(each => each.id === appId);
        if (!app || !dependency) {
            return;
        }
        const remove = 'Remove';
        const choice = await vscode.window.showWarningMessage(
            `Remove the dependency on ${dependency.name} from ${app.appJson?.name ?? app.folderLabel}?`,
            { modal: true },
            remove,
        );
        if (choice === remove && await this.deps.operations.removeReference(app, appId)) {
            this.deps.model.scheduleRefresh(0);
        }
    }

    private async update(keys: readonly string[], raiseReferences: boolean): Promise<void> {
        const rows = this.updates.filter(row => keys.includes(row.key));
        if (rows.length === 0) {
            return;
        }
        const apps = await this.withCountry(this.scopeApps().filter(app => app.appJson));
        if (!apps) {
            return;
        }
        const summary = await this.deps.operations.update(
            rows.map(row => ({ packageId: row.packageId, versionText: row.versionText, appId: row.appId })),
            apps,
            this.defaultOptions(),
            raiseReferences,
        );
        this.updates = this.updates.filter(row => !keys.includes(row.key));
        await this.finish(summary, 'Update');
    }

    public async checkUpdates(): Promise<void> {
        if (this.checkingUpdates) {
            return;
        }
        this.checkingUpdates = true;
        this.push();
        try {
            const apps = this.scopeApps();
            const installed = installedByApp(this.deps.model.installedFor(apps));
            const references = referencesByApp(apps);
            const names = new Map(apps.flatMap(app => app.appJson?.dependencies.map(dependency => [dependency.id, dependency] as const) ?? []));
            const country = this.scopeCountry(apps);
            const settings = readSettings(apps[0]?.folder);
            const { behaviour } = behaviourFor(settings.dependencyVersion, readAlSettings(apps[0]?.folder).enforceMinorVersion);
            const target = this.compatibilityTarget(apps);
            const rows: UpdateRowDto[] = [];
            const appIds = [...new Set([...installed.keys(), ...references.keys()])];
            await mapWithConcurrency(appIds, 6, async (appId) => {
                const current = installed.get(appId)?.versionText ?? references.get(appId) ?? '';
                const currentVersion = parseVersion(current);
                if (!currentVersion) {
                    return;
                }
                try {
                    const choice = chooseVariant(await this.catalog.candidates(appId), country);
                    if (!choice.primary) {
                        return;
                    }
                    const primary = choice.primary;
                    const [versions, requirements] = await Promise.all([this.catalog.versions(primary), this.versionRequirements(primary, target)]);
                    const fitting = versions.filter(version => fitsTarget(requiredApplication(primary.packageId, version, requirements.get(formatVersion(version))), target));
                    const best = selectVersion(fitting, atLeast(currentVersion), {
                        behaviour: behaviour === VersionBehaviour.lowest ? VersionBehaviour.highestMinor : behaviour,
                        exactFirst: false,
                        sameMajorFallback: true,
                        includePrerelease: settings.includePrerelease,
                    });
                    if (best && compareVersions(best, currentVersion) > 0) {
                        rows.push({
                            key: appId,
                            packageKey: appId,
                            appId,
                            name: installed.get(appId)?.name ?? names.get(appId)?.name ?? choice.primary.parsed.name,
                            publisher: installed.get(appId)?.publisher ?? names.get(appId)?.publisher ?? choice.primary.parsed.publisher,
                            currentVersion: current,
                            availableVersion: formatVersion(best),
                            packageId: choice.primary.packageId,
                            versionText: best.text,
                            referenced: references.has(appId),
                        });
                    }
                } catch (error: unknown) {
                    Logger.debug(`Update check for ${appId} failed: ${describeError(error)}`);
                }
            });
            this.updates = rows.sort((a, b) => a.name.localeCompare(b.name));
            this.updatesWereChecked = true;
        } finally {
            this.checkingUpdates = false;
            this.push();
        }
    }

    private async finish(summary: OperationSummary | undefined, verb: string): Promise<void> {
        if (!summary) {
            return;
        }
        await this.deps.model.refresh();
        await writeLockFiles(this.deps.model).catch((error: unknown) => Logger.warn(`Writing the lock files failed: ${describeError(error)}`));
        const parts: string[] = [];
        if (summary.written.length > 0) {
            parts.push(`downloaded ${summary.written.length} package${summary.written.length === 1 ? '' : 's'}`);
        }
        if (summary.removed.length > 0) {
            parts.push(`removed ${summary.removed.length} file${summary.removed.length === 1 ? '' : 's'}`);
        }
        if (summary.appJsonChanges.length > 0) {
            parts.push(`updated app.json of ${summary.appJsonChanges.join(', ')}`);
        }
        const showLog = 'Show log';
        if (summary.failed.length > 0 || summary.unresolved.length > 0) {
            const problems = [
                ...summary.unresolved.map(each => `${each.name} ${formatRange(each.range)}: ${each.reason}`),
                ...summary.failed.map(each => `${each.name}: ${each.message}`),
            ];
            problems.forEach(problem => Logger.warn(problem));
            void vscode.window.showWarningMessage(
                `${verb}: ${parts.length > 0 ? `${parts.join(', ')}, but ` : ''}${problems.length} problem${problems.length === 1 ? '' : 's'}: ${problems.slice(0, 3).join('; ')}${problems.length > 3 ? '…' : ''}`,
                showLog,
            ).then((choice) => {
                if (choice === showLog) {
                    Logger.show();
                }
            });
            return;
        }
        void vscode.window.showInformationMessage(parts.length > 0 ? `${verb}: ${parts.join(', ')}.` : `${verb}: nothing to do, everything is in place.`);
    }

    public get packageCatalog(): SourcePackageCatalog {
        return this.catalog;
    }

    public async appsFor(verb: string, uri?: vscode.Uri): Promise<WorkspaceApp[] | undefined> {
        if (uri?.path.toLowerCase().endsWith('/app.json')) {
            const app = await this.deps.model.includeApp(uri);
            return this.withCountry(app?.appJson ? [app] : []);
        }
        return this.withCountry(await this.targetsFor(verb) ?? []);
    }

    public countryOf(apps: readonly WorkspaceApp[]): string {
        return this.scopeCountry(apps);
    }

    public async openForApp(uri: vscode.Uri | undefined): Promise<void> {
        const target = uri ?? vscode.window.activeTextEditor?.document.uri;
        if (target) {
            const appJson = target.path.toLowerCase().endsWith('/app.json') ? target : undefined;
            const app = appJson ? await this.deps.model.includeApp(appJson) : await this.deps.tracker.resolve(this.deps.model);
            if (app) {
                this.setTarget(app.key);
            }
        }
        await vscode.commands.executeCommand('alpm.open');
        this.navigate({ tab: Tab.installed });
    }
}

export function toOperationOptions(options: OptionsDto): OperationOptions {
    const dependencyVersion = (Object.values(DependencyVersionSetting) as string[]).includes(options.dependencyVersion)
        ? options.dependencyVersion as DependencyVersionSetting
        : DependencyVersionSetting.followAl;
    return {
        includeDependencies: options.includeDependencies,
        preferSource: options.preferSource,
        dependencyVersion,
        replaceOtherVersions: options.replaceOtherVersions,
    };
}
