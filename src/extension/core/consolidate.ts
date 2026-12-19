import { compareVersionTexts } from '../../shared/alVersion';
import { WellKnownApp } from '../../shared/packageId';

import type { AppJson } from './appJson';

export const ConsolidateKind = {
    application: 'application',
    platform: 'platform',
    dependency: 'dependency',
} as const;
export type ConsolidateKind = typeof ConsolidateKind[keyof typeof ConsolidateKind];

export interface ConsolidateApp {
    readonly key: string;
    readonly appJson: AppJson;
}

export interface ConsolidateReference {
    readonly appKey: string;
    readonly appName: string;
    readonly version: string;
}

export interface ConsolidateGroup {
    readonly key: string;
    readonly kind: ConsolidateKind;
    readonly appId: string | undefined;
    readonly name: string;
    readonly publisher: string;
    readonly references: readonly ConsolidateReference[];
    readonly versions: readonly string[];
}

export function consolidationGroups(apps: readonly ConsolidateApp[]): ConsolidateGroup[] {
    const groups = new Map<string, { kind: ConsolidateKind; appId: string | undefined; name: string; publisher: string; references: ConsolidateReference[] }>();
    const reference = (key: string, entry: Omit<ConsolidateGroup, 'key' | 'references' | 'versions'>, appKey: string, appName: string, version: string | undefined): void => {
        if (!version) {
            return;
        }
        const group = groups.get(key) ?? { ...entry, references: [] };
        group.references.push({ appKey, appName, version });
        groups.set(key, group);
    };
    for (const app of apps) {
        const { appJson } = app;
        reference(ConsolidateKind.application, { kind: ConsolidateKind.application, appId: WellKnownApp.application, name: 'Application', publisher: 'Microsoft' }, app.key, appJson.name, appJson.application);
        reference(ConsolidateKind.platform, { kind: ConsolidateKind.platform, appId: WellKnownApp.platform, name: 'Platform', publisher: 'Microsoft' }, app.key, appJson.name, appJson.platform);
        for (const dependency of appJson.dependencies) {
            reference(dependency.id, { kind: ConsolidateKind.dependency, appId: dependency.id, name: dependency.name, publisher: dependency.publisher }, app.key, appJson.name, dependency.version);
        }
    }
    return [...groups].flatMap(([key, group]) => {
        const versions = distinctVersions(group.references.map(each => each.version));
        return versions.length > 1 ? [{ key, ...group, versions }] : [];
    }).sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind) || a.name.localeCompare(b.name));
}

function distinctVersions(versions: readonly string[]): string[] {
    const sorted = [...versions].sort((a, b) => compareVersionTexts(b, a));
    return sorted.filter((version, index) => index === 0 || compareVersionTexts(version, sorted[index - 1] ?? '') !== 0);
}

function kindOrder(kind: ConsolidateKind): number {
    return kind === ConsolidateKind.application ? 0 : kind === ConsolidateKind.platform ? 1 : 2;
}
