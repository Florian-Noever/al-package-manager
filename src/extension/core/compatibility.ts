import { compareVersions, parseVersion } from '../../shared/alVersion';
import { WellKnownApp, isApplicationAppId, isPlatformAppId, parsePackageId } from '../../shared/packageId';

import type { AlVersion } from '../../shared/alVersion';
import type { PackageDependencyInfo } from './resolver';

export interface BusinessCentralTarget {
    readonly application: AlVersion;
    readonly enforceMinor: boolean;
    readonly apps: readonly string[];
}

export interface TargetApp {
    readonly name: string;
    readonly application: string | undefined;
    readonly platform: string | undefined;
}

export function targetFor(apps: readonly TargetApp[], enforceMinor: boolean): BusinessCentralTarget | undefined {
    let lowest: AlVersion | undefined;
    const names: string[] = [];
    for (const app of apps) {
        const version = parseVersion(app.application ?? '') ?? parseVersion(app.platform ?? '');
        if (!version || version.major < 2) {
            continue;
        }
        names.push(app.name);
        if (!lowest || compareVersions(version, lowest) < 0) {
            lowest = version;
        }
    }
    return lowest ? { application: lowest, enforceMinor, apps: names } : undefined;
}

export function requiredApplication(packageId: string, version: AlVersion, dependencies: readonly PackageDependencyInfo[] | undefined): AlVersion | undefined {
    const parsed = parsePackageId(packageId);
    if (isApplicationAppId(parsed.appId) || isPlatformAppId(parsed.appId)) {
        return undefined;
    }
    if (parsed.publisher.toLowerCase() === 'microsoft') {
        return version;
    }
    const minimumOf = (appId: string): AlVersion | undefined =>
        dependencies?.find(dependency => parsePackageId(dependency.packageId).appId === appId)?.range.min;
    return minimumOf(WellKnownApp.application) ?? minimumOf(WellKnownApp.platform);
}

export function fitsTarget(required: AlVersion | undefined, target: BusinessCentralTarget | undefined): boolean {
    if (!required || !target) {
        return true;
    }
    if (required.major !== target.application.major) {
        return required.major < target.application.major;
    }
    return !target.enforceMinor || required.minor <= target.application.minor;
}

export function businessCentralLabel(version: AlVersion, withMinor: boolean): string {
    return withMinor ? `${version.major}.${version.minor}` : String(version.major);
}

export function requirementLabel(required: AlVersion, target: BusinessCentralTarget): string {
    return businessCentralLabel(required, target.enforceMinor && required.major === target.application.major);
}
