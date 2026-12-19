import { parse } from 'jsonc-parser';

import { compareVersions, parseVersion } from '../../shared/alVersion';
import { isGuid, normalizeAppId } from '../../shared/packageId';
import { ResolutionKind } from './missingAnalysis';

import type { AlVersion } from '../../shared/alVersion';
import type { AppAnalysis } from './missingAnalysis';

export const LOCK_FILE = 'alpm.lock.json';
const FORMAT = 1;

export interface LockedPackage {
    readonly appId: string;
    readonly name: string;
    readonly publisher: string;
    readonly version: string;
}

export function lockedPackages(analysis: AppAnalysis): LockedPackage[] {
    return [...analysis.resolutions].flatMap(([appId, resolution]) => {
        const installed = resolution.kind === ResolutionKind.installed ? resolution.installed : undefined;
        return installed ? [{ appId, name: installed.name, publisher: installed.publisher, version: installed.versionText }] : [];
    }).sort((a, b) => a.name.localeCompare(b.name) || a.appId.localeCompare(b.appId));
}

export function formatLockFile(app: { readonly id: string; readonly name: string }, packages: readonly LockedPackage[]): string {
    const content = {
        format: FORMAT,
        app: { id: app.id, name: app.name },
        packages: Object.fromEntries(packages.map(each => [each.appId, { name: each.name, publisher: each.publisher, version: each.version }])),
    };
    return `${JSON.stringify(content, null, 2)}\n`;
}

export function preferredVersions(text: string): Map<string, AlVersion> {
    const content = parse(text, [], { allowTrailingComma: true }) as { format?: unknown; packages?: unknown } | undefined;
    const packages = content?.format === FORMAT && typeof content.packages === 'object' && content.packages !== null ? content.packages as Record<string, unknown> : {};
    const preferred = new Map<string, AlVersion>();
    for (const [appId, entry] of Object.entries(packages)) {
        const locked = typeof entry === 'object' && entry !== null ? (entry as { version?: unknown }).version : undefined;
        const version = typeof locked === 'string' ? parseVersion(locked) : undefined;
        if (version && isGuid(normalizeAppId(appId))) {
            preferred.set(normalizeAppId(appId), version);
        }
    }
    return preferred;
}

export function mergePreferred(maps: readonly ReadonlyMap<string, AlVersion>[]): Map<string, AlVersion> {
    const merged = new Map<string, AlVersion>();
    for (const map of maps) {
        for (const [appId, version] of map) {
            const known = merged.get(appId);
            if (!known || compareVersions(version, known) > 0) {
                merged.set(appId, version);
            }
        }
    }
    return merged;
}
