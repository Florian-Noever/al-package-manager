import { compareVersions, maxVersion } from '../../shared/alVersion';
import { atLeast, ANY_VERSION } from '../../shared/versionRange';
import { OriginKind } from './model';

import type { InstalledApp, Requirement, RequirementOrigin, WorkspaceAppInfo } from './model';
import type { AlVersion } from '../../shared/alVersion';
import type { VersionRange } from '../../shared/versionRange';

export const ResolutionKind = {
    workspace: 'workspace',
    installed: 'installed',
    missing: 'missing',
} as const;
export type ResolutionKind = typeof ResolutionKind[keyof typeof ResolutionKind];

export interface Resolution {
    readonly kind: ResolutionKind;
    readonly installed?: InstalledApp;
    readonly workspaceApp?: WorkspaceAppInfo;
}

export interface MissingItem {
    readonly appId: string;
    readonly name: string;
    readonly publisher: string;
    readonly range: VersionRange;
    readonly requiredBy: readonly RequirementOrigin[];
    readonly installedVersion: string | undefined;
}

export interface AppAnalysis {
    readonly missing: readonly MissingItem[];
    readonly resolutions: ReadonlyMap<string, Resolution>;
    readonly requiredBy: ReadonlyMap<string, readonly RequirementOrigin[]>;
}

const MAX_PASSES = 8;

export function analyzeApp(app: WorkspaceAppInfo, installed: readonly InstalledApp[], workspaceApps: readonly WorkspaceAppInfo[]): AppAnalysis {
    let carried = new Map<string, AlVersion | undefined>();
    let pass = runPass(app, installed, workspaceApps, carried);
    for (let attempt = 1; attempt < MAX_PASSES && !sameMinimums(pass.minimums, carried); attempt++) {
        carried = pass.minimums;
        pass = runPass(app, installed, workspaceApps, carried);
    }
    return pass.analysis;
}

interface Pass {
    readonly minimums: Map<string, AlVersion | undefined>;
    readonly analysis: AppAnalysis;
}

function runPass(
    app: WorkspaceAppInfo,
    installed: readonly InstalledApp[],
    workspaceApps: readonly WorkspaceAppInfo[],
    carried: ReadonlyMap<string, AlVersion | undefined>,
): Pass {
    const minimums = new Map<string, AlVersion | undefined>();
    const origins = new Map<string, RequirementOrigin[]>();
    const names = new Map<string, { name: string; publisher: string }>();
    const resolutions = new Map<string, Resolution>();
    const queue: Requirement[] = [...app.requirements];

    while (queue.length > 0) {
        const requirement = queue.shift();
        if (!requirement || requirement.appId === app.appId) {
            continue;
        }
        const { appId } = requirement;
        addOrigin(origins, appId, requirement.origin);
        rememberName(names, requirement);

        const previous = minimums.get(appId);
        const known = minimums.has(appId);
        const minimum = maximum(maximum(previous, requirement.range.min), carried.get(appId));
        if (known && !isHigher(minimum, previous)) {
            continue;
        }
        minimums.set(appId, minimum);

        const provider = workspaceApps.find(candidate => candidate.appId === appId
            && candidate.key !== app.key
            && (!minimum || (candidate.version !== undefined && compareVersions(candidate.version, minimum) >= 0)));
        if (provider) {
            resolutions.set(appId, { kind: ResolutionKind.workspace, workspaceApp: provider });
            queue.push(...provider.requirements.map(each => ({
                ...each,
                origin: { kind: OriginKind.transitive, label: provider.name },
            })));
            continue;
        }

        const satisfying = installed.filter(candidate => candidate.appId === appId
            && (!minimum || compareVersions(candidate.version, minimum) >= 0));
        const best = maxBy(satisfying);
        if (best) {
            resolutions.set(appId, { kind: ResolutionKind.installed, installed: best });
            queue.push(...best.requirements);
            continue;
        }
        resolutions.set(appId, { kind: ResolutionKind.missing });
    }

    const missing: MissingItem[] = [];
    for (const [appId, resolution] of resolutions) {
        if (resolution.kind !== ResolutionKind.missing) {
            continue;
        }
        const minimum = minimums.get(appId);
        const older = maxVersion(installed.filter(candidate => candidate.appId === appId).map(candidate => candidate.version));
        const label = names.get(appId);
        missing.push({
            appId,
            name: label?.name ?? appId,
            publisher: label?.publisher ?? '',
            range: minimum ? atLeast(minimum) : ANY_VERSION,
            requiredBy: origins.get(appId) ?? [],
            installedVersion: older
                ? installed.find(candidate => candidate.appId === appId && compareVersions(candidate.version, older) === 0)?.versionText
                : undefined,
        });
    }
    missing.sort((a, b) => a.name.localeCompare(b.name));
    return { minimums, analysis: { missing, resolutions, requiredBy: origins } };
}

function addOrigin(origins: Map<string, RequirementOrigin[]>, appId: string, origin: RequirementOrigin): void {
    const list = origins.get(appId) ?? [];
    if (!list.some(existing => existing.kind === origin.kind && existing.label === origin.label && existing.appKey === origin.appKey)) {
        list.push(origin);
    }
    origins.set(appId, list);
}

function rememberName(names: Map<string, { name: string; publisher: string }>, requirement: Requirement): void {
    const current = names.get(requirement.appId);
    if (!current || (!current.name && requirement.name)) {
        names.set(requirement.appId, { name: requirement.name, publisher: requirement.publisher });
    }
}

function maximum(a: AlVersion | undefined, b: AlVersion | undefined): AlVersion | undefined {
    if (!a) {
        return b;
    }
    if (!b) {
        return a;
    }
    return compareVersions(a, b) >= 0 ? a : b;
}

function isHigher(candidate: AlVersion | undefined, previous: AlVersion | undefined): boolean {
    if (!candidate) {
        return false;
    }
    return !previous || compareVersions(candidate, previous) > 0;
}

function maxBy(apps: readonly InstalledApp[]): InstalledApp | undefined {
    let best: InstalledApp | undefined;
    for (const candidate of apps) {
        if (!best || compareVersions(candidate.version, best.version) > 0) {
            best = candidate;
        }
    }
    return best;
}

function sameMinimums(a: ReadonlyMap<string, AlVersion | undefined>, b: ReadonlyMap<string, AlVersion | undefined>): boolean {
    if (a.size !== b.size) {
        return false;
    }
    for (const [key, value] of a) {
        const other = b.get(key);
        if (!b.has(key) || (value === undefined) !== (other === undefined)) {
            return false;
        }
        if (value && other && compareVersions(value, other) !== 0) {
            return false;
        }
    }
    return true;
}
