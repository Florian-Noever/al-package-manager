import { compareVersions, isPrerelease, sameMajor, sameMinor, versionsEqual } from '../../shared/alVersion';
import { satisfies } from '../../shared/versionRange';

import type { AlVersion } from '../../shared/alVersion';
import type { VersionRange } from '../../shared/versionRange';

export const VersionBehaviour = {
    lowest: 'lowest',
    highestPatch: 'highestPatch',
    highestMinor: 'highestMinor',
    highest: 'highest',
} as const;
export type VersionBehaviour = typeof VersionBehaviour[keyof typeof VersionBehaviour];

export const DependencyVersionSetting = {
    followAl: 'followAl',
    ...VersionBehaviour,
} as const;
export type DependencyVersionSetting = typeof DependencyVersionSetting[keyof typeof DependencyVersionSetting];

export interface SelectOptions {
    readonly behaviour: VersionBehaviour;
    readonly exactFirst: boolean;
    readonly sameMajorFallback: boolean;
    readonly includePrerelease: boolean;
}

export function behaviourFor(setting: DependencyVersionSetting, enforceMinor: boolean): { behaviour: VersionBehaviour; exactFirst: boolean } {
    if (setting === DependencyVersionSetting.followAl) {
        return { behaviour: enforceMinor ? VersionBehaviour.highestPatch : VersionBehaviour.highestMinor, exactFirst: true };
    }
    return { behaviour: setting, exactFirst: false };
}

export function selectVersion<T extends AlVersion>(available: readonly T[], range: VersionRange, options: SelectOptions): T | undefined {
    const allowPrerelease = options.includePrerelease || (range.min !== undefined && isPrerelease(range.min));
    const candidates = available
        .filter(version => satisfies(version, range) && (allowPrerelease || !isPrerelease(version)))
        .sort(compareVersions);
    if (candidates.length === 0) {
        return undefined;
    }
    const anchor = range.min;
    if (options.exactFirst && anchor) {
        const exact = candidates.find(version => versionsEqual(version, anchor));
        if (exact) {
            return exact;
        }
    }
    const lowest = candidates[0];
    const highest = candidates[candidates.length - 1];
    switch (options.behaviour) {
        case VersionBehaviour.lowest:
            return lowest;
        case VersionBehaviour.highest:
            return highest;
        case VersionBehaviour.highestMinor:
            return anchor ? last(candidates.filter(version => sameMajor(version, anchor))) ?? lowest : highest;
        case VersionBehaviour.highestPatch: {
            if (!anchor) {
                return highest;
            }
            const sameLine = last(candidates.filter(version => sameMinor(version, anchor)));
            if (sameLine) {
                return sameLine;
            }
            return options.sameMajorFallback
                ? last(candidates.filter(version => sameMajor(version, anchor))) ?? lowest
                : lowest;
        }
    }
}

function last<T>(items: readonly T[]): T | undefined {
    return items[items.length - 1];
}
