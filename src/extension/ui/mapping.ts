import { compareVersionTexts, compareVersions, formatVersion } from '../../shared/alVersion';
import { firstNonEmpty } from '../../shared/text';
import { formatRange } from '../../shared/versionRange';
import { OriginKind } from '../core/model';

import type { AppDto, InstalledRowDto, ManifestDto, MissingRowDto, PackageRowDto, UpdateRowDto } from '../../shared/dto';
import type { InstalledApp, RequirementOrigin } from '../core/model';
import type { SearchHit } from '../core/searchIndex';
import type { AppFileInfo } from '../formats/appFile';
import type { Provenance } from '../operations/provenance';
import type { CacheFolder, MergedMissing, WorkspaceApp, WorkspaceModel } from '../workspace/workspaceModel';

const MAX_LOGO_BYTES = 256 * 1024;

export function toAppDto(app: WorkspaceApp, missingCount: number): AppDto {
    return {
        key: app.key,
        id: app.appJson?.id ?? '',
        name: firstNonEmpty(app.appJson?.name, app.folderLabel),
        publisher: app.appJson?.publisher ?? '',
        version: app.appJson?.version ?? '',
        folder: app.folderLabel,
        application: app.appJson?.application,
        platform: app.appJson?.platform,
        cacheFolders: app.cacheFolders.map(folder => folder.fsPath),
        country: app.country,
        missingCount,
        error: app.error,
    };
}

export interface RowContext {
    readonly installed: ReadonlyMap<string, InstalledApp>;
    readonly references: ReadonlyMap<string, string>;
    readonly sourceName: (id: string) => string;
}

export function installedByApp(installed: readonly InstalledApp[]): Map<string, InstalledApp> {
    const result = new Map<string, InstalledApp>();
    for (const app of installed) {
        const existing = result.get(app.appId);
        if (app.appId && (!existing || compareVersions(app.version, existing.version) > 0)) {
            result.set(app.appId, app);
        }
    }
    return result;
}

export function referencesByApp(apps: readonly WorkspaceApp[]): Map<string, string> {
    const result = new Map<string, string>();
    for (const app of apps) {
        for (const dependency of app.appJson?.dependencies ?? []) {
            const existing = result.get(dependency.id);
            if (!existing || compareVersionTexts(dependency.version, existing) > 0) {
                result.set(dependency.id, dependency.version);
            }
        }
    }
    return result;
}

export function toPackageRow(hit: SearchHit, context: RowContext): PackageRowDto {
    const { item, variant } = hit;
    const installed = item.appId ? context.installed.get(item.appId) : undefined;
    const referenced = item.appId ? context.references.get(item.appId) : undefined;
    return {
        key: item.key,
        appId: item.appId,
        packageId: variant.packageId,
        title: item.title,
        publisher: item.publisher,
        description: item.description,
        latestVersion: variant.latestVersion,
        country: variant.country,
        kind: variant.kind,
        sources: variant.sourceIds.map(context.sourceName),
        installedVersion: installed?.versionText,
        referencedVersion: referenced,
        updateAvailable: installed !== undefined && compareVersionTexts(variant.latestVersion, installed.versionText) > 0,
        iconUrl: item.iconUrl,
    };
}

export function toInstalledRows(apps: readonly WorkspaceApp[], model: WorkspaceModel, provenance: Provenance, updates: readonly UpdateRowDto[]): InstalledRowDto[] {
    const cacheKeys = new Set(apps.flatMap(app => app.cacheFolders.map(folder => folder.toString())));
    const caches = [...model.caches.values()].filter(cache => cacheKeys.has(cache.key));
    const usage = new Map<string, Set<string>>();
    for (const app of apps) {
        const analysis = model.analysis(app.key);
        for (const resolution of analysis?.resolutions.values() ?? []) {
            if (resolution.installed) {
                const users = usage.get(resolution.installed.key) ?? new Set<string>();
                users.add(firstNonEmpty(app.appJson?.name, app.folderLabel));
                usage.set(resolution.installed.key, users);
            }
        }
    }
    const updateByApp = new Map(updates.map(update => [update.appId, update.availableVersion]));
    return caches.flatMap(cache => cache.installed.map(installed => toInstalledRow(installed, cache, caches.length > 1, usage, provenance, updateByApp)))
        .sort((a, b) => a.name.localeCompare(b.name) || compareVersionTexts(b.version, a.version));
}

function toInstalledRow(
    installed: InstalledApp,
    cache: CacheFolder,
    showFolder: boolean,
    usage: ReadonlyMap<string, ReadonlySet<string>>,
    provenance: Provenance,
    updates: ReadonlyMap<string, string>,
): InstalledRowDto {
    const users = usage.get(installed.key);
    const update = updates.get(installed.appId);
    return {
        key: installed.key,
        packageKey: installed.appId,
        appId: installed.appId,
        name: installed.name,
        publisher: installed.publisher,
        version: installed.versionText,
        fileName: installed.fileName,
        cacheFolder: showFolder ? cache.label : '',
        size: installed.size,
        hasSource: installed.hasSource,
        format: installed.format,
        source: provenance.get(installed.key)?.sourceName,
        requiredBy: users ? [...users] : [],
        duplicate: installed.appId !== '' && cache.installed.filter(other => other.appId === installed.appId).length > 1,
        unused: !users || users.size === 0,
        updateVersion: update && compareVersionTexts(update, installed.versionText) > 0 ? update : undefined,
    };
}

export function toMissingRows(missing: readonly MergedMissing[]): MissingRowDto[] {
    return missing.map(({ item, apps }) => ({
        key: item.appId,
        appId: item.appId,
        name: item.name,
        publisher: item.publisher,
        minVersion: item.range.min ? formatVersion(item.range.min) : formatRange(item.range),
        requiredBy: [...new Set(item.requiredBy.map(describeOrigin))],
        apps: [...new Set(apps.map(app => firstNonEmpty(app.appJson?.name, app.folderLabel)))],
        installedVersion: item.installedVersion,
    }));
}

export function describeOrigin(origin: RequirementOrigin): string {
    switch (origin.kind) {
        case OriginKind.application:
            return `${origin.label} (application)`;
        case OriginKind.platform:
            return `${origin.label} (platform)`;
        case OriginKind.transitive:
            return origin.label;
        default:
            return origin.label;
    }
}

export function toManifestDto(info: AppFileInfo): ManifestDto | undefined {
    const manifest = info.manifest;
    if (!manifest) {
        return undefined;
    }
    const links = [
        { label: 'Help', url: manifest.help },
        { label: 'Website', url: manifest.url },
        { label: 'EULA', url: manifest.eula },
        { label: 'Privacy', url: manifest.privacyStatement },
    ].filter(link => /^https?:\/\//i.test(link.url));
    return {
        name: manifest.name,
        publisher: manifest.publisher,
        version: manifest.version,
        brief: manifest.brief,
        description: manifest.description,
        runtime: manifest.runtime,
        target: manifest.target,
        platform: manifest.platform,
        application: manifest.application,
        links,
        idRanges: manifest.idRanges.map(range => `${range.from}–${range.to}`),
        dependencies: manifest.dependencies.map(dependency => `${dependency.name} (${dependency.publisher}) ≥ ${dependency.minVersion}`),
        internalsVisibleTo: manifest.internalsVisibleTo.map(module => module.name),
        hasSource: info.hasSource,
        builtBy: manifest.builtBy,
        buildTimestamp: manifest.buildTimestamp,
        compilerVersion: manifest.compilerVersion,
        logo: info.logo && info.logo.data.length <= MAX_LOGO_BYTES ? `data:${info.logo.mime};base64,${base64(info.logo.data)}` : undefined,
    };
}

function base64(bytes: Uint8Array): string {
    let binary = '';
    for (let index = 0; index < bytes.length; index += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    }
    return btoa(binary);
}
