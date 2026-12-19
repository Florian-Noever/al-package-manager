import * as vscode from 'vscode';

import { compareVersionTexts, formatVersion, parseVersion, toMajorMinor } from '../../shared/alVersion';
import { appFileName } from '../../shared/appFileName';
import { mapWithConcurrency } from '../../shared/concurrency';
import { PackageKind, fullAppIdFor, isApplicationAppId, isPlatformAppId, parsePackageId } from '../../shared/packageId';
import { VersionChange, classifyVersionChange, currentVersionFor, detectFormatting, editAppJson } from '../core/appJsonEdit';
import { OriginKind } from '../core/model';
import { resolve } from '../core/resolver';
import { behaviourFor } from '../core/versionPolicy';
import { describeError } from '../feeds/http';
import { SourcePackageCatalog } from '../feeds/packageCatalog';
import { AppFormat, readAppFile } from '../formats/appFile';
import { readNupkg } from '../formats/nupkg';
import { readAlSettings } from '../services/alSettings';
import { Logger } from '../services/logger';
import { readSettings, VersionFormat } from '../services/settings';
import { lockedVersions } from '../workspace/lockFiles';
import { deleteFile, writeFileAtomic } from './fileOps';

import type { GlobalPackageCache } from './globalCache';
import type { Provenance } from './provenance';
import type { AppJsonChange } from '../core/appJsonEdit';
import type { InstalledApp, Requirement } from '../core/model';
import type { CandidatePackage, CandidateVersion, PlannedDownload, ResolveOptions, UnresolvedRequirement } from '../core/resolver';
import type { DependencyVersionSetting } from '../core/versionPolicy';
import type { AppManifest } from '../formats/manifest';
import type { SourceRegistry } from '../sources/sourceRegistry';
import type { WorkspaceApp, WorkspaceModel } from '../workspace/workspaceModel';

export interface OperationOptions {
    readonly includeDependencies: boolean;
    readonly preferSource: boolean;
    readonly dependencyVersion: DependencyVersionSetting;
    readonly replaceOtherVersions: boolean;
}

export interface OperationContext {
    readonly signal: AbortSignal;
    report(message: string, percent?: number): void;
}

export type RunOperation = <T>(title: string, work: (context: OperationContext) => Promise<T>) => Promise<T | undefined>;

export interface OperationSummary {
    readonly written: string[];
    readonly removed: string[];
    readonly unresolved: UnresolvedRequirement[];
    readonly failed: { readonly name: string; readonly message: string }[];
    readonly appJsonChanges: string[];
}

export interface PackageOperationsDeps {
    readonly model: WorkspaceModel;
    readonly registry: SourceRegistry;
    readonly cache: GlobalPackageCache;
    readonly provenance: Provenance;
    readonly run: RunOperation;
}

interface TargetGroup {
    readonly folder: vscode.Uri;
    readonly apps: WorkspaceApp[];
}

interface ExtractedApp {
    readonly bytes: Uint8Array;
    readonly manifest: AppManifest;
}

export class PackageOperations {
    private readonly deps: PackageOperationsDeps;

    public constructor(deps: PackageOperationsDeps) {
        this.deps = deps;
    }

    public catalog(restoreOnly = false): SourcePackageCatalog {
        const sources = restoreOnly
            ? this.deps.registry.restorable()
            : [...this.deps.registry.restorable(), ...this.deps.registry.all().filter(source => !source.descriptor.restore)];
        return new SourcePackageCatalog(sources, problem => Logger.warn(`${this.deps.registry.nameOf(problem.sourceId)}: ${problem.message}`));
    }

    public async download(packageId: string, versionText: string, targets: readonly WorkspaceApp[], options: OperationOptions): Promise<OperationSummary | undefined> {
        return this.deps.run(`Downloading ${parsePackageId(packageId).name}`, async (context) => {
            const summary = emptySummary();
            await this.downloadInto(packageId, versionText, targets, options, context, summary);
            return summary;
        });
    }

    public async install(packageId: string, versionText: string, targets: readonly WorkspaceApp[], options: OperationOptions): Promise<OperationSummary | undefined> {
        const parsed = parsePackageId(packageId);
        const version = parseVersion(versionText);
        if (!parsed.appId || !version) {
            void vscode.window.showErrorMessage(`${packageId} has no app ID in its package ID, so it cannot be added to app.json. Use Download instead.`);
            return undefined;
        }
        const approved: WorkspaceApp[] = [];
        for (const app of targets) {
            if (app.appJson?.id === parsed.appId) {
                void vscode.window.showWarningMessage(`${app.appJson.name} cannot depend on itself.`);
                continue;
            }
            const document = await vscode.workspace.openTextDocument(app.uri);
            const settings = readSettings(app.folder);
            const written = versionToWrite(formatVersion(version), settings.versionFormat);
            const change = changeFor(parsed.appId, { id: parsed.appId, name: '', publisher: '', version: written });
            const kind = classifyVersionChange(currentVersionFor(document.getText(), change), written);
            if (kind === VersionChange.downgrade) {
                const current = currentVersionFor(document.getText(), change) ?? '';
                const downgrade = 'Downgrade';
                const choice = await vscode.window.showWarningMessage(
                    `${app.appJson?.name ?? app.folderLabel} references ${parsed.name} ${current}. Lower it to ${written}?`,
                    { modal: true },
                    downgrade,
                );
                if (choice !== downgrade) {
                    continue;
                }
            }
            approved.push(app);
        }
        if (approved.length === 0) {
            return undefined;
        }
        return this.deps.run(`Installing ${parsed.name}`, async (context) => {
            const summary = emptySummary();
            const manifest = await this.downloadInto(packageId, versionText, approved, options, context, summary);
            if (!manifest) {
                return summary;
            }
            for (const app of approved) {
                const settings = readSettings(app.folder);
                const change = changeFor(manifest.id, {
                    id: manifest.id,
                    name: manifest.name,
                    publisher: manifest.publisher,
                    version: versionToWrite(manifest.version, settings.versionFormat),
                });
                if (await applyAppJsonChange(app, change, settings.saveAppJson)) {
                    summary.appJsonChanges.push(app.appJson?.name ?? app.folderLabel);
                }
            }
            return summary;
        });
    }

    public async restore(apps: readonly WorkspaceApp[], options: OperationOptions, appIds?: readonly string[]): Promise<OperationSummary | undefined> {
        return this.deps.run('Restoring missing dependencies', async (context) => {
            const summary = emptySummary();
            const catalog = this.catalog(true);
            const wanted = appIds ? new Set(appIds) : undefined;
            for (const group of groupByCache(apps)) {
                const requirements: Requirement[] = wanted
                    ? this.deps.model.missing(group.apps)
                        .filter(entry => wanted.has(entry.item.appId))
                        .map(entry => ({
                            appId: entry.item.appId,
                            name: entry.item.name,
                            publisher: entry.item.publisher,
                            range: entry.item.range,
                            origin: entry.item.requiredBy[0] ?? { kind: OriginKind.dependency, label: group.apps[0]?.folderLabel ?? '' },
                        }))
                    : group.apps.flatMap(app => app.info?.requirements ?? []);
                if (requirements.length === 0) {
                    continue;
                }
                context.report(`Resolving dependencies for ${group.apps.map(app => app.info?.name ?? app.folderLabel).join(', ')}`);
                const preferred = await lockedVersions(group.apps);
                const plan = await resolve(requirements, { ...this.resolveContext(group, catalog, options, context.signal), preferred });
                summary.unresolved.push(...plan.unresolved);
                await this.execute(plan.downloads, group, catalog, options, context, summary);
            }
            return summary;
        });
    }

    public async update(entries: readonly { packageId: string; versionText: string; appId: string }[], apps: readonly WorkspaceApp[], options: OperationOptions, raiseReferences: boolean): Promise<OperationSummary | undefined> {
        return this.deps.run('Updating packages', async (context) => {
            const summary = emptySummary();
            for (const entry of entries) {
                const users = apps.filter(app => this.deps.model.installedFor([app]).some(installed => installed.appId === entry.appId)
                    || app.appJson?.dependencies.some(dependency => dependency.id === entry.appId));
                const targets = users.length > 0 ? users : [...apps];
                const manifest = await this.downloadInto(entry.packageId, entry.versionText, targets, { ...options, replaceOtherVersions: true }, context, summary);
                if (!manifest || !raiseReferences) {
                    continue;
                }
                for (const app of targets) {
                    const settings = readSettings(app.folder);
                    const change = changeFor(manifest.id, {
                        id: manifest.id,
                        name: manifest.name,
                        publisher: manifest.publisher,
                        version: versionToWrite(manifest.version, settings.versionFormat),
                    });
                    const document = await vscode.workspace.openTextDocument(app.uri);
                    const current = currentVersionFor(document.getText(), change);
                    if (current && classifyVersionChange(current, versionToWrite(manifest.version, settings.versionFormat)) === VersionChange.upgrade
                        && await applyAppJsonChange(app, change, settings.saveAppJson)) {
                        summary.appJsonChanges.push(app.appJson?.name ?? app.folderLabel);
                    }
                }
            }
            return summary;
        });
    }

    public async removeFiles(files: readonly InstalledApp[]): Promise<OperationSummary | undefined> {
        return this.deps.run('Removing packages', async () => {
            const summary = emptySummary();
            for (const file of files) {
                try {
                    await deleteFile(vscode.Uri.parse(file.key));
                    this.deps.model.forgetFile(vscode.Uri.parse(file.key));
                    summary.removed.push(file.fileName);
                } catch (error: unknown) {
                    summary.failed.push({ name: file.fileName, message: describeError(error) });
                }
            }
            await this.deps.provenance.forget(files.map(file => file.key));
            this.deps.model.scheduleRefresh(0);
            return summary;
        });
    }

    public async removeReference(app: WorkspaceApp, appId: string): Promise<boolean> {
        return applyAppJsonChange(app, { kind: 'removeDependency', id: appId }, readSettings(app.folder).saveAppJson);
    }

    private async downloadInto(
        packageId: string,
        versionText: string,
        targets: readonly WorkspaceApp[],
        options: OperationOptions,
        context: OperationContext,
        summary: OperationSummary,
    ): Promise<AppManifest | undefined> {
        const catalog = this.catalog();
        context.report(`Looking up ${packageId} ${versionText}`);
        const root = await this.rootFor(catalog, packageId, versionText, options);
        let manifest: AppManifest | undefined;
        for (const group of groupByCache(targets)) {
            const plan = options.includeDependencies
                ? await resolve([], this.resolveContext(group, catalog, options, context.signal), [root])
                : { downloads: [root], unresolved: [] };
            summary.unresolved.push(...plan.unresolved);
            const written = await this.execute(plan.downloads, group, catalog, options, context, summary);
            manifest ??= written.get(root.appId);
        }
        return manifest;
    }

    private async rootFor(catalog: SourcePackageCatalog, packageId: string, versionText: string, options: OperationOptions): Promise<PlannedDownload> {
        const parsed = parsePackageId(packageId);
        const candidates = parsed.appId ? await catalog.candidates(parsed.appId) : [];
        let candidate: CandidatePackage = candidates.find(each => each.packageId.toLowerCase() === packageId.toLowerCase())
            ?? { packageId, parsed, sourceIds: this.deps.registry.all().map(source => source.id) };
        let version = (await catalog.versions(candidate)).find(each => compareVersionTexts(each.text, versionText) === 0);
        if (!version) {
            throw new Error(`${packageId} ${versionText} is not available on any enabled package source.`);
        }
        if (options.preferSource && parsed.kind === PackageKind.symbols) {
            const fullId = fullAppIdFor(packageId)?.toLowerCase();
            const full = candidates.find(each => each.packageId.toLowerCase() === fullId);
            const selected = version;
            const fullVersion = full ? (await catalog.versions(full)).find(each => compareVersionTexts(each.text, selected.text) === 0) : undefined;
            if (full && fullVersion) {
                candidate = full;
                version = fullVersion;
            }
        }
        return {
            appId: parsed.appId ?? '',
            name: parsed.name,
            publisher: parsed.publisher,
            candidate,
            version,
            requiredBy: [{ kind: OriginKind.explicit, label: 'Selected package' }],
        };
    }

    private resolveContext(group: TargetGroup, catalog: SourcePackageCatalog, options: OperationOptions, signal: AbortSignal): Parameters<typeof resolve>[1] {
        const scope = group.apps[0]?.folder;
        const settings = readSettings(scope);
        const al = readAlSettings(scope);
        const { behaviour, exactFirst } = behaviourFor(options.dependencyVersion, al.enforceMinorVersion);
        const resolveOptions: ResolveOptions = {
            country: group.apps.find(app => app.country !== '')?.country,
            preferSource: options.preferSource,
            includeDependencies: options.includeDependencies,
            select: { behaviour, exactFirst, sameMajorFallback: true, includePrerelease: settings.includePrerelease },
        };
        return {
            installed: this.deps.model.installedFor(group.apps),
            workspaceApps: this.deps.model.apps.flatMap(app => (app.info ? [app.info] : [])),
            catalog,
            options: resolveOptions,
            signal,
        };
    }

    private async execute(
        downloads: readonly PlannedDownload[],
        group: TargetGroup,
        catalog: SourcePackageCatalog,
        options: OperationOptions,
        context: OperationContext,
        summary: OperationSummary,
    ): Promise<Map<string, AppManifest>> {
        const written = new Map<string, AppManifest>();
        const total = downloads.length;
        let completed = 0;
        const limit = readSettings().maxConcurrentDownloads;
        await mapWithConcurrency(downloads, limit, async (download) => {
            context.signal.throwIfAborted();
            const label = `${download.name} ${download.version.text}`;
            try {
                const bytes = await this.packageBytes(catalog, download.candidate, download.version, context, label);
                const extracted = extractApp(bytes, download.appId);
                const manifest = extracted.manifest;
                const fileName = appFileName(manifest.publisher, manifest.name, manifest.version);
                const target = vscode.Uri.joinPath(group.folder, fileName);
                await writeFileAtomic(target, extracted.bytes);
                this.deps.model.forgetFile(target);
                summary.written.push(fileName);
                written.set(manifest.id, manifest);
                const sourceId = download.version.sourceIds[0] ?? '';
                await this.deps.provenance.record(target.toString(), {
                    packageId: download.candidate.packageId,
                    version: download.version.text,
                    sourceId,
                    sourceName: this.deps.registry.nameOf(sourceId),
                    country: download.candidate.parsed.country,
                    kind: download.candidate.parsed.kind,
                });
                if (options.replaceOtherVersions) {
                    const others = (this.deps.model.caches.get(group.folder.toString())?.installed ?? [])
                        .filter(installed => installed.appId === manifest.id && installed.fileName.toLowerCase() !== fileName.toLowerCase());
                    for (const other of others) {
                        try {
                            await deleteFile(vscode.Uri.parse(other.key));
                            this.deps.model.forgetFile(vscode.Uri.parse(other.key));
                            summary.removed.push(other.fileName);
                        } catch (error: unknown) {
                            summary.failed.push({ name: other.fileName, message: `could not be removed: ${describeError(error)}` });
                        }
                    }
                }
            } catch (error: unknown) {
                if (context.signal.aborted) {
                    throw error;
                }
                Logger.error(`Downloading ${label} failed: ${describeError(error)}`);
                summary.failed.push({ name: label, message: describeError(error) });
            }
            completed++;
            context.report(`${completed}/${total} ${label}`, total === 0 ? 100 : Math.round((completed / total) * 100));
        });
        this.deps.model.scheduleRefresh(0);
        return written;
    }

    private async packageBytes(catalog: SourcePackageCatalog, candidate: CandidatePackage, version: CandidateVersion, context: OperationContext, label: string): Promise<Uint8Array> {
        const cached = await this.deps.cache.get(candidate.packageId, version.text);
        if (cached) {
            return cached;
        }
        const { bytes } = await catalog.download(candidate, version, {
            signal: context.signal,
            onProgress: (received, total) => context.report(`${label}: ${formatSize(received)}${total ? ` of ${formatSize(total)}` : ''}`),
        });
        await this.deps.cache.put(candidate.packageId, version.text, bytes);
        return bytes;
    }
}

export function extractApp(nupkg: Uint8Array, expectedAppId: string): ExtractedApp {
    const content = readNupkg(nupkg);
    if (!content.appBytes) {
        throw new Error('the package contains no .app file');
    }
    const info = readAppFile(content.appBytes);
    const bytes = info.format === AppFormat.readyToRun && info.innerApp ? info.innerApp : content.appBytes;
    if (!info.manifest) {
        throw new Error('the app in the package has no readable manifest');
    }
    if (expectedAppId && info.manifest.id !== expectedAppId) {
        throw new Error(`the package contains app ${info.manifest.id} instead of ${expectedAppId}`);
    }
    return { bytes, manifest: info.manifest };
}

export function groupByCache(apps: readonly WorkspaceApp[]): TargetGroup[] {
    const groups = new Map<string, TargetGroup>();
    for (const app of apps) {
        const folder = app.cacheFolders[0];
        if (!folder) {
            continue;
        }
        const group = groups.get(folder.toString()) ?? { folder, apps: [] };
        group.apps.push(app);
        groups.set(folder.toString(), group);
    }
    return [...groups.values()];
}

export function changeFor(appId: string, dependency: { id: string; name: string; publisher: string; version: string }): AppJsonChange {
    if (isApplicationAppId(appId)) {
        return { kind: 'application', version: dependency.version };
    }
    if (isPlatformAppId(appId)) {
        return { kind: 'platform', version: dependency.version };
    }
    return { kind: 'dependency', dependency };
}

export function versionToWrite(version: string, format: VersionFormat): string {
    const parsed = parseVersion(version);
    if (!parsed) {
        return version;
    }
    return formatVersion(format === VersionFormat.majorMinor ? toMajorMinor(parsed) : parsed);
}

export async function applyAppJsonChange(app: WorkspaceApp, change: AppJsonChange, save: boolean): Promise<boolean> {
    const document = await vscode.workspace.openTextDocument(app.uri);
    const wasDirty = document.isDirty;
    const text = document.getText();
    const edits = editAppJson(text, change, detectFormatting(text));
    if (edits.length === 0) {
        return false;
    }
    const workspaceEdit = new vscode.WorkspaceEdit();
    for (const edit of edits) {
        workspaceEdit.replace(document.uri, new vscode.Range(document.positionAt(edit.offset), document.positionAt(edit.offset + edit.length)), edit.content);
    }
    if (!await vscode.workspace.applyEdit(workspaceEdit)) {
        return false;
    }
    if (save && !wasDirty) {
        await document.save();
    }
    return true;
}

function emptySummary(): OperationSummary {
    return { written: [], removed: [], unresolved: [], failed: [], appJsonChanges: [] };
}

function formatSize(bytes: number): string {
    return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
