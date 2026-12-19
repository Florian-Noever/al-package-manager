import { OriginKind, rangeFromMinimum } from '../../extension/core/model';
import { resolve } from '../../extension/core/resolver';
import { SearchIndex } from '../../extension/core/searchIndex';
import { VersionBehaviour } from '../../extension/core/versionPolicy';
import { AppSourceCatalog } from '../../extension/feeds/appSource';
import { CatalogStore } from '../../extension/feeds/catalogStore';
import { HttpClient, describeError } from '../../extension/feeds/http';
import { loadMicrosoftLogo } from '../../extension/feeds/microsoftLogo';
import { StoreResolver } from '../../extension/feeds/storeResolver';
import { NuGetSource, SourceKind } from '../../extension/feeds/nugetSource';
import { SourcePackageCatalog } from '../../extension/feeds/packageCatalog';
import { readAppFile } from '../../extension/formats/appFile';
import { readNupkg } from '../../extension/formats/nupkg';
import { WellKnownApp } from '../../shared/packageId';

import type { SourceDescriptor } from '../../extension/feeds/nugetSource';

const FEED = 'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging';

function descriptor(id: string, name: string, feed: string, browse = true): SourceDescriptor {
    return {
        id,
        name,
        url: `${FEED}/${feed}/nuget/v3/index.json`,
        kind: SourceKind.public,
        authentication: undefined,
        browse,
        restore: true,
        fromWorkspace: false,
    };
}

function log(message: string): void {
    process.stdout.write(`${message}\n`);
}

async function main(): Promise<void> {
    const http = new HttpClient({ userAgent: 'al-package-manager-smoke/0.1' });
    const symbols = new NuGetSource(descriptor('ms', 'Microsoft Symbols', 'MSSymbols'), http);
    const appsource = new NuGetSource(descriptor('as', 'AppSource Symbols', 'AppSourceSymbols'), http);
    const apps = new NuGetSource(descriptor('msapps', 'Microsoft Apps', 'MSApps', false), http);

    const files = new Map<string, string>();
    const store = new CatalogStore({
        read: name => Promise.resolve(files.get(name)),
        write: (name, content) => {
            files.set(name, content);
            return Promise.resolve();
        },
    });

    let started = Date.now();
    const catalog = await store.fetch(appsource, { prerelease: false });
    log(`AppSource catalog: ${catalog.entries.length} packages in ${Date.now() - started} ms, stored ${(files.get('catalog-as.json')?.length ?? 0) / 1024 | 0} KB`);
    started = Date.now();
    const msCatalog = await store.fetch(symbols, { prerelease: false });
    log(`MSSymbols catalog: ${msCatalog.entries.length} packages in ${Date.now() - started} ms`);

    started = Date.now();
    const index = new SearchIndex([...catalog.entries, ...msCatalog.entries]);
    log(`Index: ${index.size} packages built in ${Date.now() - started} ms`);
    for (const query of ['continia banking', 'base application', 'continia software', 'publisher:microsoft test']) {
        started = Date.now();
        const result = index.search({ text: query, take: 5, hideTests: !query.includes('test') });
        log(`  "${query}": ${result.total} hits in ${Date.now() - started} ms → ${result.hits.map(hit => `${hit.item.title} (${hit.variant.latestVersion})`).join('; ')}`);
    }

    const packages = new SourcePackageCatalog([symbols, appsource, apps], problem => log(`  problem on ${problem.sourceId}: ${problem.message}`));
    started = Date.now();
    const plan = await resolve([
        { appId: '4b915d7e-c02a-435f-85ab-649086c1e002', name: 'Continia Core', publisher: 'Continia Software', range: rangeFromMinimum('27.0.0.0'), origin: { kind: OriginKind.dependency, label: 'Smoke' } },
        { appId: WellKnownApp.application, name: 'Application', publisher: 'Microsoft', range: rangeFromMinimum('27.0.0.0'), origin: { kind: OriginKind.application, label: 'Smoke' } },
    ], {
        installed: [],
        workspaceApps: [],
        catalog: packages,
        options: {
            country: 'DE',
            preferSource: true,
            includeDependencies: true,
            select: { behaviour: VersionBehaviour.highestMinor, exactFirst: true, sameMajorFallback: true, includePrerelease: false },
        },
    });
    log(`Plan (DE, prefer source) in ${Date.now() - started} ms:`);
    for (const download of plan.downloads) {
        log(`  ${download.candidate.packageId} ${download.version.text} [${download.version.sourceIds.join(',')}]`);
    }
    for (const unresolved of plan.unresolved) {
        log(`  UNRESOLVED ${unresolved.name}: ${unresolved.reason}`);
    }

    const core = plan.downloads.find(download => download.appId === '4b915d7e-c02a-435f-85ab-649086c1e002');
    if (core) {
        started = Date.now();
        const { bytes } = await packages.download(core.candidate, core.version);
        const content = readNupkg(bytes);
        const info = content.appBytes ? readAppFile(content.appBytes) : undefined;
        log(`Downloaded ${core.candidate.packageId} (${bytes.length} bytes) in ${Date.now() - started} ms: ${info?.manifest?.publisher}_${info?.manifest?.name}_${info?.manifest?.version}, ${info?.manifest?.dependencies.length} deps, source files: ${info?.hasSource}`);
    }

    await lookUpIcons(http, apps);
}

async function lookUpIcons(http: HttpClient, apps: NuGetSource): Promise<void> {
    const started = Date.now();
    const icons = new StoreResolver({
        catalog: new AppSourceCatalog(http),
        storage: { read: () => Promise.resolve(undefined), write: () => Promise.resolve() },
        microsoftLogo: () => loadMicrosoftLogo([apps]),
        onError: (error) => {
            log(`  icon lookup failed: ${describeError(error)}`);
        },
    });
    const found = await icons.resolve([
        { appId: '0ecdfda1-ed72-415c-b929-093b2e2e98ad', publisher: 'Continia Software' },
        { appId: '4b915d7e-c02a-435f-85ab-649086c1e002', publisher: 'Continia Software' },
        { appId: WellKnownApp.baseApplication, publisher: 'Microsoft' },
        { appId: '00000000-0000-0000-0000-000000000001', publisher: 'No Such Publisher' },
    ]);
    log(`Icons in ${Date.now() - started} ms:`);
    for (const [appId, icon] of found) {
        log(`  ${appId}: ${icon ? `${icon.tile ? '[tile] ' : ''}${icon.url.slice(0, 100)}` : 'none'}`);
    }
    const listing = await icons.listing({ appId: '0ecdfda1-ed72-415c-b929-093b2e2e98ad', publisher: 'Continia Software' });
    log(`Listing: ${listing ? `${listing.url} (version ${listing.version ?? '?'})` : 'none'}`);
}

main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    process.exit(1);
});
