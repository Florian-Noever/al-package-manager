import { strToU8, zipSync } from 'fflate';

import { compareVersionTexts } from '../../shared/alVersion';
import { normalizeIdPart } from '../../shared/packageId';
import { readAppFile } from '../formats/appFile';
import { readNupkg } from '../formats/nupkg';

import type { AppManifest } from '../formats/manifest';

export interface FolderEntry {
    readonly name: string;
    readonly directory: boolean;
}

export interface FolderFileSystem {
    list(path: readonly string[]): Promise<FolderEntry[]>;
    read(path: readonly string[]): Promise<Uint8Array>;
}

export const FOLDER_FEED_BASE = 'https://folder.alpm.invalid/';
export const FOLDER_FEED_INDEX = `${FOLDER_FEED_BASE}index.json`;

const MAX_DEPTH = 3;
const RESCAN_AFTER_MS = 30_000;

interface FolderPackage {
    readonly id: string;
    readonly version: string;
    readonly title: string;
    readonly description: string;
    readonly authors: string;
    readonly dependencies: readonly { readonly id: string; readonly range: string }[];
    readonly path: readonly string[];
    readonly source: 'nupkg' | 'app';
}

export function isFolderLocation(url: string): boolean {
    return !/^https?:\/\//i.test(url.trim());
}

export class FolderFeed {
    private readonly fs: FolderFileSystem;
    private readonly now: () => number;
    private scan: { readonly at: number; readonly packages: Promise<FolderPackage[]> } | undefined;

    public constructor(fs: FolderFileSystem, now: () => number = Date.now) {
        this.fs = fs;
        this.now = now;
    }

    public readonly fetch = async (input: string | URL | Request): Promise<Response> => {
        const url = new URL(input instanceof Request ? input.url : input.toString());
        if (!url.href.startsWith(FOLDER_FEED_BASE)) {
            return notFound();
        }
        const route = decodeURIComponent(url.pathname).split('/').filter(Boolean);
        if (route.length === 1 && route[0] === 'index.json') {
            return json({
                version: '3.0.0',
                resources: [
                    { '@id': `${FOLDER_FEED_BASE}query`, '@type': 'SearchQueryService' },
                    { '@id': `${FOLDER_FEED_BASE}flat/`, '@type': 'PackageBaseAddress/3.0.0' },
                    { '@id': `${FOLDER_FEED_BASE}registration/`, '@type': 'RegistrationsBaseUrl/3.6.0' },
                ],
            });
        }
        const packages = await this.packages();
        if (route.length === 1 && route[0] === 'query') {
            return json(search(packages, url.searchParams));
        }
        const [area, id, versionOrIndex, file] = route;
        const versions = packages.filter(each => each.id.toLowerCase() === id?.toLowerCase()).sort((a, b) => compareVersionTexts(a.version, b.version));
        if (versions.length === 0) {
            return notFound();
        }
        if (area === 'flat' && versionOrIndex === 'index.json') {
            return json({ versions: versions.map(each => each.version.toLowerCase()) });
        }
        if (area === 'registration' && versionOrIndex === 'index.json') {
            return json({ items: [{ items: versions.map(each => registrationLeaf(each)) }] });
        }
        const match = versions.find(each => compareVersionTexts(each.version, versionOrIndex ?? '') === 0);
        if (area !== 'flat' || !match || !file) {
            return notFound();
        }
        if (file.toLowerCase().endsWith('.nuspec')) {
            return new Response(nuspecXml(match), { status: 200, headers: { 'content-type': 'application/xml' } });
        }
        if (file.toLowerCase().endsWith('.nupkg')) {
            const bytes = await this.fs.read(match.path);
            return new Response(match.source === 'nupkg' ? bytes : wrapApp(match, bytes), { status: 200, headers: { 'content-type': 'application/octet-stream' } });
        }
        return notFound();
    };

    private packages(): Promise<FolderPackage[]> {
        if (!this.scan || this.now() - this.scan.at > RESCAN_AFTER_MS) {
            const packages = this.collect([], 0);
            this.scan = { at: this.now(), packages };
            packages.catch(() => {
                this.scan = undefined;
            });
        }
        return this.scan.packages;
    }

    private async collect(path: readonly string[], depth: number): Promise<FolderPackage[]> {
        const entries = await this.fs.list(path);
        const found = await Promise.all(entries.map(async (entry): Promise<FolderPackage[]> => {
            const child = [...path, entry.name];
            if (entry.directory) {
                return depth < MAX_DEPTH ? this.collect(child, depth + 1).catch(() => []) : [];
            }
            const lower = entry.name.toLowerCase();
            if (!lower.endsWith('.nupkg') && !lower.endsWith('.app')) {
                return [];
            }
            try {
                const described = describe(child, await this.fs.read(child));
                return described ? [described] : [];
            } catch {
                return [];
            }
        }));
        return found.flat();
    }
}

function describe(path: readonly string[], bytes: Uint8Array): FolderPackage | undefined {
    if (path.at(-1)?.toLowerCase().endsWith('.nupkg')) {
        const nuspec = readNupkg(bytes).nuspec;
        return nuspec ? {
            id: nuspec.id,
            version: nuspec.version,
            title: nuspec.title || nuspec.id,
            description: nuspec.description,
            authors: nuspec.authors,
            dependencies: nuspec.dependencies.map(each => ({ id: each.id, range: each.range })),
            path,
            source: 'nupkg',
        } : undefined;
    }
    const manifest = readAppFile(bytes).manifest;
    return manifest ? fromManifest(path, manifest) : undefined;
}

function fromManifest(path: readonly string[], manifest: AppManifest): FolderPackage {
    const dependencies = [
        ...(manifest.application ? [{ id: 'Microsoft.Application.symbols', range: `[${manifest.application}, )` }] : []),
        ...(manifest.platform ? [{ id: 'Microsoft.Platform.symbols', range: `[${manifest.platform}, )` }] : []),
        ...manifest.dependencies.map(each => ({ id: packageIdFor(each.publisher, each.name, each.id), range: `[${each.minVersion}, )` })),
    ];
    return {
        id: packageIdFor(manifest.publisher, manifest.name, manifest.id),
        version: manifest.version,
        title: manifest.name,
        description: manifest.brief || manifest.description,
        authors: manifest.publisher,
        dependencies,
        path,
        source: 'app',
    };
}

function packageIdFor(publisher: string, name: string, appId: string): string {
    return `${normalizeIdPart(publisher)}.${normalizeIdPart(name)}.${appId.toLowerCase()}`;
}

function search(packages: readonly FolderPackage[], parameters: URLSearchParams): unknown {
    const text = (parameters.get('q') ?? '').trim().toLowerCase();
    const prerelease = parameters.get('prerelease') === 'true';
    const skip = Number(parameters.get('skip') ?? 0);
    const take = Number(parameters.get('take') ?? 100);
    const byId = new Map<string, FolderPackage[]>();
    for (const each of packages) {
        if ((!prerelease && each.version.includes('-')) || (text !== '' && !`${each.id} ${each.title}`.toLowerCase().includes(text))) {
            continue;
        }
        const key = each.id.toLowerCase();
        byId.set(key, [...byId.get(key) ?? [], each]);
    }
    const data = [...byId.values()].map((versions) => {
        const sorted = [...versions].sort((a, b) => compareVersionTexts(a.version, b.version));
        const latest = sorted[sorted.length - 1];
        return {
            id: latest.id,
            version: latest.version,
            title: latest.title,
            description: latest.description,
            authors: latest.authors,
            versions: sorted.map(each => ({ version: each.version })),
        };
    }).sort((a, b) => a.id.localeCompare(b.id));
    return { totalHits: data.length, data: data.slice(skip, skip + take) };
}

function registrationLeaf(each: FolderPackage): unknown {
    return {
        catalogEntry: {
            id: each.id,
            version: each.version,
            listed: true,
            dependencyGroups: [{ dependencies: each.dependencies }],
        },
        packageContent: `${FOLDER_FEED_BASE}flat/${each.id.toLowerCase()}/${each.version.toLowerCase()}/${each.id.toLowerCase()}.${each.version.toLowerCase()}.nupkg`,
    };
}

function wrapApp(each: FolderPackage, app: Uint8Array): Uint8Array {
    return zipSync({ [`${each.id}.nuspec`]: strToU8(nuspecXml(each)), [each.path.at(-1) ?? `${each.id}.app`]: app });
}

function nuspecXml(each: FolderPackage): string {
    const dependencies = each.dependencies.map(dependency => `<dependency id="${xml(dependency.id)}" version="${xml(dependency.range)}" />`).join('');
    return `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://schemas.microsoft.com/packaging/2013/05/nuspec.xsd">
  <metadata>
    <id>${xml(each.id)}</id>
    <version>${xml(each.version)}</version>
    <title>${xml(each.title)}</title>
    <authors>${xml(each.authors)}</authors>
    <description>${xml(each.description)}</description>
    <dependencies>${dependencies}</dependencies>
  </metadata>
</package>`;
}

function xml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function json(value: unknown): Response {
    return new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
}

function notFound(): Response {
    return new Response('not found', { status: 404 });
}
