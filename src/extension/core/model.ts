import { parseVersion } from '../../shared/alVersion';
import { WellKnownApp, normalizeAppId } from '../../shared/packageId';
import { ANY_VERSION, atLeast } from '../../shared/versionRange';

import type { AppJson } from './appJson';
import type { AppFormat } from '../formats/appFile';
import type { AppManifest } from '../formats/manifest';
import type { AlVersion } from '../../shared/alVersion';
import type { VersionRange } from '../../shared/versionRange';

export const OriginKind = {
    dependency: 'dependency',
    application: 'application',
    platform: 'platform',
    transitive: 'transitive',
    explicit: 'explicit',
} as const;
export type OriginKind = typeof OriginKind[keyof typeof OriginKind];

export interface RequirementOrigin {
    readonly kind: OriginKind;
    readonly label: string;
    readonly appKey?: string;
}

export interface Requirement {
    readonly appId: string;
    readonly name: string;
    readonly publisher: string;
    readonly range: VersionRange;
    readonly origin: RequirementOrigin;
}

export interface InstalledApp {
    readonly key: string;
    readonly cacheKey: string;
    readonly fileName: string;
    readonly appId: string;
    readonly name: string;
    readonly publisher: string;
    readonly version: AlVersion;
    readonly versionText: string;
    readonly requirements: readonly Requirement[];
    readonly hasSource: boolean;
    readonly format: AppFormat;
    readonly size: number;
    readonly mtime: number;
}

export interface WorkspaceAppInfo {
    readonly key: string;
    readonly appId: string;
    readonly name: string;
    readonly publisher: string;
    readonly version: AlVersion | undefined;
    readonly versionText: string;
    readonly requirements: readonly Requirement[];
    readonly cacheKeys: readonly string[];
}

export const APPLICATION_NAME = 'Application';
export const PLATFORM_NAME = 'System';
export const MICROSOFT = 'Microsoft';

export function rangeFromMinimum(text: string | undefined): VersionRange {
    const version = text ? parseVersion(text) : undefined;
    return version ? atLeast(version) : ANY_VERSION;
}

export function requirementsFromAppJson(app: AppJson, appKey: string): Requirement[] {
    const label = app.name || appKey;
    const requirements: Requirement[] = app.dependencies.map(dependency => ({
        appId: dependency.id,
        name: dependency.name,
        publisher: dependency.publisher,
        range: rangeFromMinimum(dependency.version),
        origin: { kind: OriginKind.dependency, label, appKey },
    }));
    if (app.application) {
        requirements.push({
            appId: WellKnownApp.application,
            name: APPLICATION_NAME,
            publisher: MICROSOFT,
            range: rangeFromMinimum(app.application),
            origin: { kind: OriginKind.application, label, appKey },
        });
    }
    if (app.platform) {
        requirements.push({
            appId: WellKnownApp.platform,
            name: PLATFORM_NAME,
            publisher: MICROSOFT,
            range: rangeFromMinimum(app.platform),
            origin: { kind: OriginKind.platform, label, appKey },
        });
    }
    return requirements;
}

export function requirementsFromManifest(manifest: AppManifest): Requirement[] {
    const origin: RequirementOrigin = { kind: OriginKind.transitive, label: `${manifest.name} ${manifest.version}`.trim() };
    const requirements: Requirement[] = manifest.dependencies.map(dependency => ({
        appId: normalizeAppId(dependency.id),
        name: dependency.name,
        publisher: dependency.publisher,
        range: rangeFromMinimum(dependency.minVersion),
        origin,
    }));
    const listed = new Set(requirements.map(requirement => requirement.appId));
    const self = normalizeAppId(manifest.id);
    if (isMeaningfulVersion(manifest.application) && !listed.has(WellKnownApp.application) && self !== WellKnownApp.application) {
        requirements.push({
            appId: WellKnownApp.application,
            name: APPLICATION_NAME,
            publisher: MICROSOFT,
            range: rangeFromMinimum(manifest.application),
            origin,
        });
    }
    if (isMeaningfulVersion(manifest.platform) && !listed.has(WellKnownApp.platform) && self !== WellKnownApp.platform) {
        requirements.push({
            appId: WellKnownApp.platform,
            name: PLATFORM_NAME,
            publisher: MICROSOFT,
            range: rangeFromMinimum(manifest.platform),
            origin,
        });
    }
    return requirements;
}

function isMeaningfulVersion(text: string): boolean {
    const version = parseVersion(text);
    return version !== undefined && (version.major > 0 || version.minor > 0 || version.build > 0 || version.revision > 0);
}
