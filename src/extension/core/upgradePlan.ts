import { compareVersions, formatVersion, parseVersion } from '../../shared/alVersion';
import { fitsTarget } from './compatibility';

import type { AlVersion } from '../../shared/alVersion';

export interface DependencyOption {
    readonly version: AlVersion;
    readonly text: string;
    readonly required: AlVersion | undefined;
}

export interface DependencyInput {
    readonly id: string;
    readonly name: string;
    readonly publisher: string;
    readonly current: string;
    readonly options: readonly DependencyOption[] | undefined;
    readonly inWorkspace: boolean;
}

export interface AppInput {
    readonly application: string | undefined;
    readonly platform: string | undefined;
    readonly runtime: string | undefined;
    readonly dependencies: readonly DependencyInput[];
}

export type PlannedChange =
    | { readonly kind: 'application' | 'platform' | 'runtime'; readonly from: string; readonly to: string }
    | { readonly kind: 'dependency'; readonly id: string; readonly name: string; readonly publisher: string; readonly from: string; readonly to: string };

export interface AppPlan {
    readonly changes: readonly PlannedChange[];
    readonly problems: readonly string[];
}

const FIRST_RUNTIME_MAJOR = 15;

export function maxRuntimeFor(businessCentral: AlVersion): AlVersion | undefined {
    return businessCentral.major >= FIRST_RUNTIME_MAJOR ? { major: businessCentral.major - 11, minor: 0, build: 0, revision: 0, prerelease: '' } : undefined;
}

export function planVersionChange(app: AppInput, target: AlVersion, enforceMinor: boolean, toWrite: (version: string) => string): AppPlan {
    const changes: PlannedChange[] = [];
    const problems: string[] = [];
    const targetText = formatVersion({ ...target, build: 0, revision: 0 });

    const application = parseVersion(app.application ?? '');
    if (application && compareVersions(application, target) !== 0) {
        changes.push({ kind: 'application', from: app.application ?? '', to: targetText });
    }
    const platform = parseVersion(app.platform ?? '');
    if (platform && platform.major >= 2 && compareVersions(platform, target) !== 0) {
        changes.push({ kind: 'platform', from: app.platform ?? '', to: targetText });
    }
    const runtime = parseVersion(app.runtime ?? '');
    const maxRuntime = maxRuntimeFor(target);
    if (runtime && maxRuntime && compareVersions(runtime, maxRuntime) > 0) {
        changes.push({ kind: 'runtime', from: app.runtime ?? '', to: `${maxRuntime.major}.${maxRuntime.minor}` });
    }

    const businessCentral = { application: target, enforceMinor, apps: [] };
    for (const dependency of app.dependencies) {
        if (dependency.inWorkspace) {
            continue;
        }
        if (!dependency.options || dependency.options.length === 0) {
            problems.push(`${dependency.name} isn't on any package source`);
            continue;
        }
        const best = dependency.options
            .filter(option => option.version.prerelease === '' && fitsTarget(option.required, businessCentral))
            .sort((a, b) => compareVersions(a.version, b.version))
            .at(-1);
        if (!best) {
            problems.push(`${dependency.name} has no version for Business Central ${target.major}`);
            continue;
        }
        const next = toWrite(best.text);
        const current = parseVersion(dependency.current);
        const nextVersion = parseVersion(next);
        if (!current || !nextVersion || compareVersions(current, nextVersion) !== 0) {
            changes.push({ kind: 'dependency', id: dependency.id, name: dependency.name, publisher: dependency.publisher, from: dependency.current, to: next });
        }
    }
    return { changes, problems };
}

export function describeChange(change: PlannedChange): string {
    const label = change.kind === 'dependency' ? change.name : change.kind;
    return `${label} ${change.from} → ${change.to}`;
}
