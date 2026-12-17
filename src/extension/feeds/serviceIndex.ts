export interface ServiceIndex {
    readonly url: string;
    readonly searchUrl: string | undefined;
    readonly registrationsUrl: string | undefined;
    readonly packageBaseUrl: string | undefined;
    readonly origins: readonly string[];
}

const SEARCH_TYPES = [
    'SearchQueryService/3.5.0',
    'SearchQueryService/3.0.0-rc',
    'SearchQueryService',
    'SearchQueryService/3.0.0-beta',
];

const REGISTRATION_TYPES = [
    'RegistrationsBaseUrl/3.6.0',
    'RegistrationsBaseUrl/Versioned',
    'RegistrationsBaseUrl/3.4.0',
    'RegistrationsBaseUrl/3.0.0-rc',
    'RegistrationsBaseUrl/3.0.0-beta',
    'RegistrationsBaseUrl',
];

const PACKAGE_BASE_TYPES = ['PackageBaseAddress/3.0.0'];

export function parseServiceIndex(url: string, json: unknown): ServiceIndex | undefined {
    if (typeof json !== 'object' || json === null) {
        return undefined;
    }
    const resources = (json as { resources?: unknown }).resources;
    if (!Array.isArray(resources)) {
        return undefined;
    }
    const byType = new Map<string, string>();
    const origins = new Set<string>([originOf(url)].filter(origin => origin !== ''));
    for (const resource of resources as unknown[]) {
        if (typeof resource !== 'object' || resource === null) {
            continue;
        }
        const id = (resource as Record<string, unknown>)['@id'];
        const type = (resource as Record<string, unknown>)['@type'];
        if (typeof id !== 'string' || id === '') {
            continue;
        }
        const types = Array.isArray(type) ? type : [type];
        for (const each of types) {
            if (typeof each === 'string' && !byType.has(each)) {
                byType.set(each, id);
            }
        }
        if (/^https?:/i.test(id)) {
            const origin = originOf(id);
            if (origin) {
                origins.add(origin);
            }
        }
    }
    const pick = (types: readonly string[]): string | undefined => {
        for (const type of types) {
            const found = byType.get(type);
            if (found) {
                return withTrailingSlash(found);
            }
        }
        return undefined;
    };
    const search = pick(SEARCH_TYPES);
    return {
        url,
        searchUrl: search?.replace(/\/$/, ''),
        registrationsUrl: pick(REGISTRATION_TYPES),
        packageBaseUrl: pick(PACKAGE_BASE_TYPES),
        origins: [...origins],
    };
}

export function serviceIndexCandidates(url: string): string[] {
    const trimmed = url.trim().replace(/\/+$/, '');
    if (/\.json$/i.test(trimmed)) {
        return [trimmed];
    }
    const candidates = [`${trimmed}/nuget/v3/index.json`, `${trimmed}/v3/index.json`, `${trimmed}/index.json`, trimmed];
    const ordered = /\/_packaging\//i.test(trimmed) ? candidates : [`${trimmed}/index.json`, `${trimmed}/v3/index.json`, ...candidates];
    return [...new Set(ordered)];
}

function withTrailingSlash(url: string): string {
    return url.endsWith('/') ? url : `${url}/`;
}

function originOf(url: string): string {
    try {
        return new URL(url).origin;
    } catch {
        return '';
    }
}
