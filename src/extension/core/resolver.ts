import { compareVersions, formatVersion, sameMinor, versionsEqual } from '../../shared/alVersion';
import { PackageKind, WellKnownApp, parsePackageId } from '../../shared/packageId';
import { formatRange, intersectRanges, satisfies } from '../../shared/versionRange';
import { OriginKind } from './model';
import { selectVersion } from './versionPolicy';

import type { InstalledApp, Requirement, RequirementOrigin, WorkspaceAppInfo } from './model';
import type { SelectOptions } from './versionPolicy';
import type { AlVersion } from '../../shared/alVersion';
import type { ParsedPackageId } from '../../shared/packageId';
import type { VersionRange } from '../../shared/versionRange';

export interface CandidatePackage {
    readonly packageId: string;
    readonly parsed: ParsedPackageId;
    readonly sourceIds: readonly string[];
}

export interface CandidateVersion extends AlVersion {
    readonly text: string;
    readonly sourceIds: readonly string[];
}

export interface PackageDependencyInfo {
    readonly packageId: string;
    readonly range: VersionRange;
}

export interface ResolverCatalog {
    candidates(appId: string, signal?: AbortSignal): Promise<readonly CandidatePackage[]>;
    versions(candidate: CandidatePackage, signal?: AbortSignal): Promise<readonly CandidateVersion[]>;
    dependencies(candidate: CandidatePackage, version: CandidateVersion, signal?: AbortSignal): Promise<readonly PackageDependencyInfo[]>;
}

export interface ResolveOptions {
    readonly country: string | undefined;
    readonly preferSource: boolean;
    readonly select: SelectOptions;
    readonly includeDependencies: boolean;
}

export interface PlannedDownload {
    readonly appId: string;
    readonly name: string;
    readonly publisher: string;
    readonly candidate: CandidatePackage;
    readonly version: CandidateVersion;
    readonly requiredBy: readonly RequirementOrigin[];
}

export interface UnresolvedRequirement {
    readonly appId: string;
    readonly name: string;
    readonly publisher: string;
    readonly range: VersionRange;
    readonly reason: string;
    readonly requiredBy: readonly RequirementOrigin[];
}

export interface ResolveResult {
    readonly downloads: readonly PlannedDownload[];
    readonly unresolved: readonly UnresolvedRequirement[];
}

export interface ResolveContext {
    readonly installed: readonly InstalledApp[];
    readonly workspaceApps: readonly WorkspaceAppInfo[];
    readonly catalog: ResolverCatalog;
    readonly options: ResolveOptions;
    readonly signal?: AbortSignal;
    readonly excludeAppKey?: string;
    readonly preferred?: ReadonlyMap<string, AlVersion>;
}

type Decision =
    | { readonly kind: 'workspace'; readonly app: WorkspaceAppInfo }
    | { readonly kind: 'installed'; readonly app: InstalledApp }
    | { readonly kind: 'download'; readonly download: PlannedDownload }
    | { readonly kind: 'unresolved'; readonly reason: string };

interface AppState {
    range: VersionRange;
    name: string;
    publisher: string;
    readonly origins: RequirementOrigin[];
    decision?: Decision;
}

export interface VariantChoice {
    readonly primary: CandidatePackage | undefined;
    readonly full: CandidatePackage | undefined;
}

export function chooseVariant(candidates: readonly CandidatePackage[], country: string | undefined): VariantChoice {
    const usable = candidates.filter(candidate => candidate.parsed.kind !== PackageKind.runtime);
    const wanted = country && country.toUpperCase() !== 'W1' ? country.toUpperCase() : undefined;
    const local = wanted ? usable.filter(candidate => candidate.parsed.country === wanted) : [];
    const worldwide = usable.filter(candidate => !candidate.parsed.country);
    const pool = local.length > 0 ? local : worldwide.length > 0 ? worldwide : usable;
    const symbols = pool.find(candidate => candidate.parsed.kind === PackageKind.symbols);
    const full = pool.find(candidate => candidate.parsed.kind === PackageKind.app);
    return { primary: symbols ?? full, full: symbols ? full : undefined };
}

export async function resolve(
    requirements: readonly Requirement[],
    context: ResolveContext,
    roots: readonly PlannedDownload[] = [],
): Promise<ResolveResult> {
    const states = new Map<string, AppState>();
    const queue: Requirement[] = [];
    const enqueue = (items: readonly Requirement[]): void => {
        queue.push(...items);
        for (const item of items) {
            if (!isSatisfiedLocally(item, context)) {
                context.catalog.candidates(item.appId, context.signal).catch(() => undefined);
            }
        }
    };

    for (const root of roots) {
        states.set(root.appId, {
            range: { min: root.version, minInclusive: true, max: root.version, maxInclusive: true },
            name: root.name,
            publisher: root.publisher,
            origins: [...root.requiredBy],
            decision: { kind: 'download', download: root },
        });
        if (context.options.includeDependencies) {
            enqueue(await dependencyRequirements(root, context));
        }
    }
    enqueue(requirements);

    while (queue.length > 0) {
        context.signal?.throwIfAborted();
        const requirement = queue.shift();
        if (!requirement) {
            break;
        }
        const state = states.get(requirement.appId) ?? {
            range: requirement.range,
            name: requirement.name,
            publisher: requirement.publisher,
            origins: [],
        };
        if (!states.has(requirement.appId)) {
            states.set(requirement.appId, state);
        } else {
            state.range = intersectRanges(state.range, requirement.range) ?? higherMinimum(state.range, requirement.range);
        }
        if (!state.name && requirement.name) {
            state.name = requirement.name;
            state.publisher = requirement.publisher;
        }
        addOrigin(state.origins, requirement.origin);

        if (state.decision && decisionSatisfies(state.decision, state.range)) {
            continue;
        }
        state.decision = await decide(requirement.appId, state, context, decidedVersion(states.get(WellKnownApp.application)?.decision));
        if (state.decision.kind === 'workspace') {
            const provider = state.decision.app;
            enqueue(provider.requirements.map(each => ({ ...each, origin: { kind: OriginKind.transitive, label: provider.name } })));
        } else if (state.decision.kind === 'installed' && context.options.includeDependencies) {
            enqueue(state.decision.app.requirements);
        } else if (state.decision.kind === 'download' && context.options.includeDependencies) {
            enqueue(await dependencyRequirements(state.decision.download, context));
        }
    }

    const downloads: PlannedDownload[] = [];
    const unresolved: UnresolvedRequirement[] = [];
    for (const [appId, state] of states) {
        if (state.decision?.kind === 'download') {
            downloads.push({ ...state.decision.download, requiredBy: [...state.origins] });
        } else if (state.decision?.kind === 'unresolved') {
            unresolved.push({
                appId,
                name: state.name || appId,
                publisher: state.publisher,
                range: state.range,
                reason: state.decision.reason,
                requiredBy: [...state.origins],
            });
        }
    }
    return { downloads, unresolved };
}

async function decide(appId: string, state: AppState, context: ResolveContext, applicationVersion: AlVersion | undefined): Promise<Decision> {
    const provider = context.workspaceApps.find(app => app.appId === appId
        && app.key !== context.excludeAppKey
        && app.version !== undefined
        && satisfies(app.version, state.range));
    if (provider) {
        return { kind: 'workspace', app: provider };
    }
    const installed = context.installed
        .filter(app => app.appId === appId && satisfies(app.version, state.range))
        .sort((a, b) => compareVersions(b.version, a.version))[0];
    if (installed) {
        return { kind: 'installed', app: installed };
    }

    const candidates = await context.catalog.candidates(appId, context.signal);
    const choice = chooseVariant(candidates, context.options.country);
    if (!choice.primary) {
        return { kind: 'unresolved', reason: 'not found on any package source' };
    }
    const versions = await context.catalog.versions(choice.primary, context.signal);
    const preferred = context.preferred?.get(appId);
    const selected = (preferred ? versions.find(version => versionsEqual(version, preferred) && satisfies(version, state.range)) : undefined)
        ?? alignedWithApplication(choice.primary, versions, state.range, applicationVersion)
        ?? selectVersion(versions, state.range, context.options.select);
    if (!selected) {
        return { kind: 'unresolved', reason: `no version ${formatRange(state.range)} on ${choice.primary.packageId}` };
    }

    let candidate = choice.primary;
    let version = selected;
    if (context.options.preferSource && choice.full) {
        const fullVersions = await context.catalog.versions(choice.full, context.signal);
        const match = fullVersions.find(each => versionsEqual(each, selected));
        if (match) {
            candidate = choice.full;
            version = match;
        }
    }
    return {
        kind: 'download',
        download: {
            appId,
            name: state.name || candidate.parsed.name,
            publisher: state.publisher || candidate.parsed.publisher,
            candidate,
            version,
            requiredBy: state.origins,
        },
    };
}

async function dependencyRequirements(download: PlannedDownload, context: ResolveContext): Promise<Requirement[]> {
    const dependencies = await context.catalog.dependencies(download.candidate, download.version, context.signal);
    const origin: RequirementOrigin = { kind: OriginKind.transitive, label: `${download.name} ${formatVersion(download.version)}` };
    return dependencies.flatMap((dependency) => {
        const parsed = parsePackageId(dependency.packageId);
        if (!parsed.appId || parsed.appId === download.appId) {
            return [];
        }
        return [{
            appId: parsed.appId,
            name: '',
            publisher: '',
            range: dependency.range,
            origin,
        }];
    });
}

export function alignedWithApplication<T extends AlVersion>(
    candidate: CandidatePackage,
    versions: readonly T[],
    range: VersionRange,
    applicationVersion: AlVersion | undefined,
): T | undefined {
    const { appId, publisher } = candidate.parsed;
    if (!applicationVersion || publisher.toLowerCase() !== 'microsoft' || appId === WellKnownApp.application || appId === WellKnownApp.platform) {
        return undefined;
    }
    const allowed = versions.filter(version => satisfies(version, range));
    return allowed.find(version => versionsEqual(version, applicationVersion))
        ?? allowed.filter(version => sameMinor(version, applicationVersion)).sort(compareVersions).at(-1);
}

function decidedVersion(decision: Decision | undefined): AlVersion | undefined {
    switch (decision?.kind) {
        case 'workspace':
            return decision.app.version;
        case 'installed':
            return decision.app.version;
        case 'download':
            return decision.download.version;
        default:
            return undefined;
    }
}

function isSatisfiedLocally(requirement: Requirement, context: ResolveContext): boolean {
    return context.workspaceApps.some(app => app.appId === requirement.appId && app.version !== undefined && satisfies(app.version, requirement.range))
        || context.installed.some(app => app.appId === requirement.appId && satisfies(app.version, requirement.range));
}

function decisionSatisfies(decision: Decision, range: VersionRange): boolean {
    switch (decision.kind) {
        case 'workspace':
            return decision.app.version !== undefined && satisfies(decision.app.version, range);
        case 'installed':
            return satisfies(decision.app.version, range);
        case 'download':
            return satisfies(decision.download.version, range);
        case 'unresolved':
            return false;
    }
}

function higherMinimum(a: VersionRange, b: VersionRange): VersionRange {
    if (!a.min) {
        return b;
    }
    if (!b.min) {
        return a;
    }
    return compareVersions(a.min, b.min) >= 0 ? a : b;
}

function addOrigin(origins: RequirementOrigin[], origin: RequirementOrigin): void {
    if (!origins.some(existing => existing.kind === origin.kind && existing.label === origin.label && existing.appKey === origin.appKey)) {
        origins.push(origin);
    }
}
