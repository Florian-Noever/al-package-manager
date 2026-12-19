import { compareVersions, formatVersion, parseVersion } from '../../shared/alVersion';
import { WellKnownApp, normalizeAppId, parsePackageId } from '../../shared/packageId';
import { ANY_VERSION, parseRange } from '../../shared/versionRange';
import { describeError } from './http';

import type { NuGetSource } from './nugetSource';
import type { CandidatePackage, CandidateVersion, PackageDependencyInfo, ResolverCatalog } from '../core/resolver';

export interface SourceProblem {
    readonly sourceId: string;
    readonly message: string;
    readonly error: unknown;
}

export class SourcePackageCatalog implements ResolverCatalog {
    private readonly sources: ReadonlyMap<string, NuGetSource>;
    private readonly candidateCache = new Map<string, Promise<CandidatePackage[]>>();
    private readonly versionCache = new Map<string, Promise<CandidateVersion[]>>();
    private readonly dependencyCache = new Map<string, Promise<Map<string, PackageDependencyInfo[]>>>();
    private readonly onProblem: (problem: SourceProblem) => void;

    public constructor(sources: readonly NuGetSource[], onProblem: (problem: SourceProblem) => void = () => undefined) {
        this.sources = new Map(sources.map(source => [source.id, source]));
        this.onProblem = onProblem;
    }

    public source(id: string): NuGetSource | undefined {
        return this.sources.get(id);
    }

    public candidates(appId: string, signal?: AbortSignal): Promise<readonly CandidatePackage[]> {
        const key = normalizeAppId(appId);
        let cached = this.candidateCache.get(key);
        if (!cached) {
            cached = this.findCandidates(key, signal);
            this.candidateCache.set(key, cached);
            cached.catch(() => this.candidateCache.delete(key));
        }
        return cached;
    }

    public versions(candidate: CandidatePackage, signal?: AbortSignal): Promise<readonly CandidateVersion[]> {
        const key = candidate.packageId.toLowerCase();
        let cached = this.versionCache.get(key);
        if (!cached) {
            cached = this.loadVersions(candidate, signal);
            this.versionCache.set(key, cached);
            cached.catch(() => this.versionCache.delete(key));
        }
        return cached;
    }

    public async dependencies(candidate: CandidatePackage, version: CandidateVersion, signal?: AbortSignal): Promise<readonly PackageDependencyInfo[]> {
        for (const sourceId of version.sourceIds) {
            const source = this.sources.get(sourceId);
            if (!source) {
                continue;
            }
            try {
                const nuspec = await source.nuspec(candidate.packageId, version.text, signal);
                if (nuspec) {
                    return nuspec.dependencies.map(dependency => ({
                        packageId: dependency.id,
                        range: parseRange(dependency.range) ?? ANY_VERSION,
                    }));
                }
            } catch (error: unknown) {
                this.report(sourceId, error);
            }
        }
        return [];
    }

    public dependenciesByVersion(candidate: CandidatePackage, signal?: AbortSignal): Promise<ReadonlyMap<string, readonly PackageDependencyInfo[]>> {
        const key = candidate.packageId.toLowerCase();
        let cached = this.dependencyCache.get(key);
        if (!cached) {
            cached = this.loadDependencies(candidate, signal);
            this.dependencyCache.set(key, cached);
            cached.catch(() => this.dependencyCache.delete(key));
        }
        return cached;
    }

    public async download(
        candidate: CandidatePackage,
        version: CandidateVersion,
        options: { signal?: AbortSignal; onProgress?: (received: number, total: number | undefined) => void } = {},
    ): Promise<{ bytes: Uint8Array; sourceId: string }> {
        let lastError: unknown;
        for (const sourceId of version.sourceIds) {
            const source = this.sources.get(sourceId);
            if (!source) {
                continue;
            }
            try {
                return { bytes: await source.download(candidate.packageId, version.text, options), sourceId };
            } catch (error: unknown) {
                if (options.signal?.aborted) {
                    throw error;
                }
                lastError = error;
                this.report(sourceId, error);
            }
        }
        throw lastError instanceof Error ? lastError : new Error(`${candidate.packageId} ${version.text} could not be downloaded`);
    }

    private async findCandidates(appId: string, signal?: AbortSignal): Promise<CandidatePackage[]> {
        const query = appId === WellKnownApp.application
            ? 'Microsoft.Application'
            : appId === WellKnownApp.platform ? 'Microsoft.Platform' : appId;
        const merged = new Map<string, { packageId: string; sourceIds: string[] }>();
        await Promise.all([...this.sources.values()].map(async (source) => {
            try {
                const results = await source.search(query, { take: 200, prerelease: true, ...(signal ? { signal } : {}) });
                for (const result of results) {
                    if (parsePackageId(result.id).appId !== appId) {
                        continue;
                    }
                    const key = result.id.toLowerCase();
                    const existing = merged.get(key) ?? { packageId: result.id, sourceIds: [] };
                    if (!existing.sourceIds.includes(source.id)) {
                        existing.sourceIds.push(source.id);
                    }
                    merged.set(key, existing);
                }
            } catch (error: unknown) {
                if (signal?.aborted) {
                    throw error;
                }
                this.report(source.id, error);
            }
        }));
        const order = [...this.sources.keys()];
        return [...merged.values()].map(each => ({
            packageId: each.packageId,
            parsed: parsePackageId(each.packageId),
            sourceIds: [...each.sourceIds].sort((a, b) => order.indexOf(a) - order.indexOf(b)),
        }));
    }

    private async loadVersions(candidate: CandidatePackage, signal?: AbortSignal): Promise<CandidateVersion[]> {
        const merged = new Map<string, { text: string; sourceIds: string[] }>();
        for (const sourceId of candidate.sourceIds) {
            const source = this.sources.get(sourceId);
            if (!source) {
                continue;
            }
            try {
                for (const text of await source.versions(candidate.packageId, signal)) {
                    const version = parseVersion(text);
                    if (!version) {
                        continue;
                    }
                    const key = formatVersion(version);
                    const existing = merged.get(key) ?? { text, sourceIds: [] };
                    existing.sourceIds.push(sourceId);
                    merged.set(key, existing);
                }
            } catch (error: unknown) {
                if (signal?.aborted) {
                    throw error;
                }
                this.report(sourceId, error);
            }
        }
        return [...merged.values()]
            .flatMap((each) => {
                const version = parseVersion(each.text);
                return version ? [{ ...version, text: each.text, sourceIds: each.sourceIds }] : [];
            })
            .sort(compareVersions);
    }

    private async loadDependencies(candidate: CandidatePackage, signal?: AbortSignal): Promise<Map<string, PackageDependencyInfo[]>> {
        for (const sourceId of candidate.sourceIds) {
            const source = this.sources.get(sourceId);
            if (!source) {
                continue;
            }
            try {
                const registration = await source.registration(candidate.packageId, signal);
                if (registration.length > 0) {
                    return new Map(registration.flatMap((entry) => {
                        const version = parseVersion(entry.version);
                        return version
                            ? [[formatVersion(version), entry.dependencies.map(dependency => ({ packageId: dependency.id, range: parseRange(dependency.range) ?? ANY_VERSION }))]]
                            : [];
                    }));
                }
            } catch (error: unknown) {
                if (signal?.aborted) {
                    throw error;
                }
                this.report(sourceId, error);
            }
        }
        return new Map();
    }

    private report(sourceId: string, error: unknown): void {
        this.onProblem({ sourceId, message: describeError(error), error });
    }
}
