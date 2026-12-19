import { compareVersionTexts } from '../../shared/alVersion';
import { mapWithConcurrency } from '../../shared/concurrency';
import { packagePatternMatcher } from '../../shared/patterns';
import { firstNonEmpty } from '../../shared/text';
import { parseNuspec } from '../formats/nuspec';
import { HttpError, describeError, isNotFound, redactUrl } from './http';
import { parseServiceIndex, serviceIndexCandidates } from './serviceIndex';

import type { Authorizer, HttpClient } from './http';
import type { ServiceIndex } from './serviceIndex';
import type { NuspecDependency, NuspecInfo } from '../formats/nuspec';

export const SourceKind = {
    public: 'public',
    private: 'private',
    al: 'al',
    alGo: 'alGo',
} as const;
export type SourceKind = typeof SourceKind[keyof typeof SourceKind];

export const AuthMethod = {
    basic: 'basic',
    browser: 'browser',
    microsoft: 'microsoft',
    github: 'github',
} as const;
export type AuthMethod = typeof AuthMethod[keyof typeof AuthMethod];

export interface SourceDescriptor {
    readonly id: string;
    readonly name: string;
    readonly url: string;
    readonly kind: SourceKind;
    readonly authentication: AuthMethod | undefined;
    readonly browse: boolean;
    readonly restore: boolean;
    readonly fromWorkspace: boolean;
    readonly username?: string;
    readonly tenant?: string;
    readonly provider?: string;
    readonly patterns?: readonly string[];
}

export interface SearchResultPackage {
    readonly id: string;
    readonly version: string;
    readonly title: string;
    readonly description: string;
    readonly authors: string;
    readonly iconUrl: string | undefined;
    readonly projectUrl: string | undefined;
    readonly versions: readonly string[];
}

export interface RegistrationVersion {
    readonly version: string;
    readonly published: string | undefined;
    readonly listed: boolean;
    readonly dependencies: readonly NuspecDependency[];
    readonly packageContent: string | undefined;
    readonly deprecated: boolean;
}

export interface SearchOptions {
    readonly skip?: number;
    readonly take?: number;
    readonly prerelease?: boolean;
    readonly signal?: AbortSignal;
}

export interface ListOptions {
    readonly prerelease?: boolean;
    readonly pageSize?: number;
    readonly concurrency?: number;
    readonly signal?: AbortSignal;
    readonly onPage?: (count: number) => void;
}

const MAX_PAGES = 800;
const GITHUB_PAGE_SIZE = 100;
const GITHUB_LISTING_REUSE_MS = 60_000;

export interface GitHubApi {
    readonly base: string;
    readonly owner: string;
}

export function githubApiFor(url: string): GitHubApi | undefined {
    const match = /^https:\/\/nuget\.(?:pkg\.github\.com|([a-z0-9-]+)\.ghe\.com)\/([^/?#]+)/i.exec(url);
    if (!match?.[2]) {
        return undefined;
    }
    return { base: match[1] ? `https://api.${match[1].toLowerCase()}.ghe.com` : 'https://api.github.com', owner: match[2] };
}

export class NuGetSource {
    public readonly descriptor: SourceDescriptor;
    private readonly http: HttpClient;
    private readonly authorizer: Authorizer | undefined;
    private index: Promise<ServiceIndex> | undefined;
    private trustedOrigins = new Set<string>();
    private readonly github: GitHubApi | undefined;
    private readonly serves: (packageId: string) => boolean;
    private readonly indexUrl: string | undefined;
    private githubListing: { readonly at: number; readonly prerelease: boolean; readonly packages: Promise<SearchResultPackage[]> } | undefined;

    public constructor(descriptor: SourceDescriptor, http: HttpClient, authorizer?: Authorizer, indexUrl?: string) {
        this.descriptor = descriptor;
        this.http = http;
        this.authorizer = authorizer;
        this.indexUrl = indexUrl;
        try {
            this.trustedOrigins.add(new URL(descriptor.url).origin);
        } catch {
            this.trustedOrigins = new Set();
        }
        this.serves = packagePatternMatcher(descriptor.patterns);
        this.github = githubApiFor(descriptor.url);
        if (this.github) {
            this.trustedOrigins.add(new URL(this.github.base).origin);
        }
    }

    public get id(): string {
        return this.descriptor.id;
    }

    public async checkConnection(signal?: AbortSignal): Promise<void> {
        this.index = undefined;
        await this.serviceIndex(signal);
    }

    public serviceIndex(signal?: AbortSignal): Promise<ServiceIndex> {
        this.index ??= this.loadServiceIndex(signal).catch((error: unknown) => {
            this.index = undefined;
            throw error;
        });
        return this.index;
    }

    public async search(query: string, options: SearchOptions = {}): Promise<SearchResultPackage[]> {
        return (await this.searchAll(query, options)).filter(result => this.serves(result.id));
    }

    private async searchAll(query: string, options: SearchOptions): Promise<SearchResultPackage[]> {
        if (this.github) {
            return this.searchGitHub(this.github, query, options);
        }
        const index = await this.serviceIndex(options.signal);
        if (!index.searchUrl) {
            throw new HttpError(0, this.descriptor.url, `${this.descriptor.name} has no search service`);
        }
        const parameters = new URLSearchParams({
            q: query,
            skip: String(options.skip ?? 0),
            take: String(options.take ?? 100),
            prerelease: String(options.prerelease ?? false),
            semVerLevel: '2.0.0',
        });
        const json = await this.http.json<{ data?: unknown }>(`${index.searchUrl}?${parameters.toString()}`, this.requestOptions(options.signal));
        return Array.isArray(json.data) ? json.data.flatMap(toSearchResult) : [];
    }

    public async listAll(options: ListOptions = {}): Promise<SearchResultPackage[]> {
        const take = options.pageSize ?? 250;
        const concurrency = Math.max(1, options.concurrency ?? 8);
        const all: SearchResultPackage[] = [];
        for (let first = 0; first < MAX_PAGES; first += concurrency) {
            const pages = Array.from({ length: concurrency }, (_, offset) => first + offset);
            const results = await Promise.all(pages.map(page => this.searchAll('', {
                skip: page * take,
                take,
                prerelease: options.prerelease ?? false,
                ...(options.signal ? { signal: options.signal } : {}),
            })));
            let complete = false;
            for (const result of results) {
                all.push(...result);
                complete ||= result.length < take;
            }
            options.onPage?.(all.length);
            if (complete) {
                break;
            }
        }
        return all.filter(result => this.serves(result.id));
    }

    public async versions(packageId: string, signal?: AbortSignal): Promise<string[]> {
        if (!this.serves(packageId)) {
            return [];
        }
        const index = await this.serviceIndex(signal);
        if (index.packageBaseUrl) {
            try {
                const json = await this.http.json<{ versions?: unknown }>(
                    `${index.packageBaseUrl}${packageId.toLowerCase()}/index.json`,
                    this.requestOptions(signal),
                );
                return Array.isArray(json.versions)
                    ? json.versions.filter((each): each is string => typeof each === 'string').sort(compareVersionTexts)
                    : [];
            } catch (error: unknown) {
                if (isNotFound(error)) {
                    return [];
                }
                throw error;
            }
        }
        return (await this.registration(packageId, signal)).map(each => each.version).sort(compareVersionTexts);
    }

    public async registration(packageId: string, signal?: AbortSignal): Promise<RegistrationVersion[]> {
        if (!this.serves(packageId)) {
            return [];
        }
        const index = await this.serviceIndex(signal);
        if (!index.registrationsUrl) {
            return [];
        }
        let root: { items?: unknown };
        try {
            root = await this.http.json(`${index.registrationsUrl}${packageId.toLowerCase()}/index.json`, this.requestOptions(signal));
        } catch (error: unknown) {
            if (isNotFound(error)) {
                return [];
            }
            throw error;
        }
        const versions: RegistrationVersion[] = [];
        for (const page of asArray(root.items)) {
            const pageRecord = asRecord(page);
            let items = asArray(pageRecord?.items);
            const pageUrl = pageRecord?.['@id'];
            if (items.length === 0 && typeof pageUrl === 'string') {
                const loaded = await this.http.json<{ items?: unknown }>(pageUrl, this.requestOptions(signal));
                items = asArray(loaded.items);
            }
            versions.push(...items.flatMap(toRegistrationVersion));
        }
        return versions.sort((a, b) => compareVersionTexts(a.version, b.version));
    }

    public async nuspec(packageId: string, version: string, signal?: AbortSignal): Promise<NuspecInfo | undefined> {
        if (!this.serves(packageId)) {
            return undefined;
        }
        const index = await this.serviceIndex(signal);
        if (index.packageBaseUrl) {
            const id = packageId.toLowerCase();
            const lowerVersion = version.toLowerCase();
            try {
                const xml = await this.http.text(`${index.packageBaseUrl}${id}/${lowerVersion}/${id}.nuspec`, this.requestOptions(signal));
                const parsed = parseNuspec(xml);
                if (parsed) {
                    return parsed;
                }
            } catch (error: unknown) {
                if (!isNotFound(error)) {
                    throw error;
                }
            }
        }
        const entry = (await this.registration(packageId, signal)).find(each => compareVersionTexts(each.version, version) === 0);
        return entry
            ? { id: packageId, version: entry.version, title: '', description: '', authors: '', projectUrl: '', iconUrl: '', licenseUrl: '', tags: '', dependencies: entry.dependencies }
            : undefined;
    }

    public async download(packageId: string, version: string, options: { signal?: AbortSignal; onProgress?: (received: number, total: number | undefined) => void } = {}): Promise<Uint8Array> {
        if (!this.serves(packageId)) {
            throw new HttpError(404, this.descriptor.url, `${this.descriptor.name} is not trusted for ${packageId}`);
        }
        const index = await this.serviceIndex(options.signal);
        let url: string | undefined;
        if (index.packageBaseUrl) {
            const id = packageId.toLowerCase();
            const lowerVersion = version.toLowerCase();
            url = `${index.packageBaseUrl}${id}/${lowerVersion}/${id}.${lowerVersion}.nupkg`;
        } else {
            url = (await this.registration(packageId, options.signal))
                .find(each => compareVersionTexts(each.version, version) === 0)?.packageContent;
        }
        if (!url) {
            throw new HttpError(404, this.descriptor.url, `${packageId} ${version} is not on ${this.descriptor.name}`);
        }
        return this.http.bytes(url, { ...this.requestOptions(options.signal), ...(options.onProgress ? { onProgress: options.onProgress } : {}) });
    }

    private async searchGitHub(github: GitHubApi, query: string, options: SearchOptions): Promise<SearchResultPackage[]> {
        const all = await this.githubPackages(github, options.prerelease ?? false, options.signal);
        const text = query.trim().toLowerCase();
        const matches = text === '' ? all : all.filter(each => each.id.toLowerCase().includes(text));
        const skip = options.skip ?? 0;
        return matches.slice(skip, skip + (options.take ?? 100));
    }

    private githubPackages(github: GitHubApi, prerelease: boolean, signal?: AbortSignal): Promise<SearchResultPackage[]> {
        const cached = this.githubListing;
        if (cached?.prerelease === prerelease && Date.now() - cached.at < GITHUB_LISTING_REUSE_MS) {
            return cached.packages;
        }
        const packages = this.listGitHub(github, prerelease, signal);
        this.githubListing = { at: Date.now(), prerelease, packages };
        packages.catch(() => {
            if (this.githubListing?.packages === packages) {
                this.githubListing = undefined;
            }
        });
        return packages;
    }

    private async listGitHub(github: GitHubApi, prerelease: boolean, signal?: AbortSignal): Promise<SearchResultPackage[]> {
        const options = { ...this.requestOptions(signal), accept: 'application/vnd.github+json' };
        const owner = await this.http.json<{ type?: unknown }>(`${github.base}/users/${encodeURIComponent(github.owner)}`, options);
        const scope = owner.type === 'Organization' ? 'orgs' : 'users';
        const names: string[] = [];
        for (let page = 1; page <= MAX_PAGES; page++) {
            const batch = asArray(await this.http.json<unknown>(
                `${github.base}/${scope}/${encodeURIComponent(github.owner)}/packages?package_type=nuget&per_page=${GITHUB_PAGE_SIZE}&page=${page}`,
                options,
            ));
            names.push(...batch.flatMap((each) => {
                const name = asRecord(each)?.name;
                return typeof name === 'string' ? [name] : [];
            }));
            if (batch.length < GITHUB_PAGE_SIZE) {
                break;
            }
        }
        const packages = await mapWithConcurrency(names, 8, async (id): Promise<SearchResultPackage | undefined> => {
            const versions = (await this.versions(id, signal)).filter(version => prerelease || !version.includes('-'));
            const latest = versions.at(-1);
            if (!latest) {
                return undefined;
            }
            const nuspec = await this.nuspec(id, latest, signal).catch(() => undefined);
            return {
                id,
                version: latest,
                title: firstNonEmpty(nuspec?.title, id),
                description: nuspec?.description ?? '',
                authors: nuspec?.authors ?? '',
                iconUrl: firstNonEmpty(nuspec?.iconUrl) || undefined,
                projectUrl: firstNonEmpty(nuspec?.projectUrl) || undefined,
                versions,
            };
        });
        return packages.filter((each): each is SearchResultPackage => each !== undefined);
    }

    private async loadServiceIndex(signal?: AbortSignal): Promise<ServiceIndex> {
        let lastError: unknown;
        for (const candidate of this.indexUrl ? [this.indexUrl] : serviceIndexCandidates(this.descriptor.url)) {
            try {
                const json = await this.http.json<unknown>(candidate, this.requestOptions(signal));
                const index = parseServiceIndex(candidate, json);
                if (index) {
                    index.origins.forEach(origin => this.trustedOrigins.add(origin));
                    return index;
                }
            } catch (error: unknown) {
                if (signal?.aborted || (error instanceof HttpError && (error.status === 401 || error.status === 403))) {
                    throw error;
                }
                lastError = error;
            }
        }
        if (lastError) {
            throw lastError instanceof Error ? lastError : new Error(describeError(lastError));
        }
        throw new HttpError(0, this.descriptor.url, `${redactUrl(this.descriptor.url)} is not a NuGet v3 service index`);
    }

    private requestOptions(signal?: AbortSignal): { signal?: AbortSignal; authorize?: Authorizer } {
        const authorizer = this.authorizer;
        return {
            ...(signal ? { signal } : {}),
            ...(authorizer
                ? { authorize: (url: URL) => (this.trustedOrigins.has(url.origin) ? authorizer(url) : Promise.resolve(undefined)) }
                : {}),
        };
    }
}

function toSearchResult(value: unknown): SearchResultPackage[] {
    const record = asRecord(value);
    const id = record?.id;
    if (!record || typeof id !== 'string') {
        return [];
    }
    const versions = asArray(record.versions)
        .map(each => asRecord(each)?.version)
        .filter((each): each is string => typeof each === 'string');
    return [{
        id,
        version: stringOf(record.version),
        title: stringOf(record.title) || id,
        description: stringOf(record.description) || stringOf(record.summary),
        authors: Array.isArray(record.authors) ? record.authors.filter(each => typeof each === 'string').join(', ') : stringOf(record.authors),
        iconUrl: stringOf(record.iconUrl) || undefined,
        projectUrl: stringOf(record.projectUrl) || undefined,
        versions,
    }];
}

function toRegistrationVersion(value: unknown): RegistrationVersion[] {
    const record = asRecord(value);
    const entry = asRecord(record?.catalogEntry);
    const version = entry?.version;
    if (!record || !entry || typeof version !== 'string') {
        return [];
    }
    const dependencies = asArray(entry.dependencyGroups)
        .flatMap(group => asArray(asRecord(group)?.dependencies))
        .flatMap((dependency) => {
            const each = asRecord(dependency);
            return typeof each?.id === 'string' ? [{ id: each.id, range: stringOf(each.range) }] : [];
        });
    return [{
        version,
        published: stringOf(entry.published) || undefined,
        listed: entry.listed !== false,
        dependencies,
        packageContent: stringOf(record.packageContent) || stringOf(entry.packageContent) || undefined,
        deprecated: entry.deprecation !== undefined,
    }];
}

function asArray(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function stringOf(value: unknown): string {
    return typeof value === 'string' ? value : '';
}
