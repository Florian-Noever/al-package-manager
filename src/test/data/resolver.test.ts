import { describe, expect, it } from 'vitest';

import { OriginKind, rangeFromMinimum } from '../../extension/core/model';
import { chooseVariant, resolve } from '../../extension/core/resolver';
import { VersionBehaviour } from '../../extension/core/versionPolicy';
import { compareVersions, parseVersion } from '../../shared/alVersion';
import { WellKnownApp, normalizeAppId, parsePackageId } from '../../shared/packageId';
import { parseRange } from '../../shared/versionRange';
import { must } from '../support/must';

import type { CandidatePackage, CandidateVersion, PackageDependencyInfo, ResolveOptions, ResolverCatalog } from '../../extension/core/resolver';
import type { Requirement } from '../../extension/core/model';

interface FakePackage {
    readonly id: string;
    readonly source: string;
    readonly versions: Record<string, { id: string; range: string }[]>;
}

class FakeCatalog implements ResolverCatalog {
    public readonly calls: string[] = [];
    private readonly packages: readonly FakePackage[];

    public constructor(packages: readonly FakePackage[]) {
        this.packages = packages;
    }

    public candidates(appId: string): Promise<readonly CandidatePackage[]> {
        this.calls.push(`candidates ${appId}`);
        return Promise.resolve(this.packages
            .filter(each => parsePackageId(each.id).appId === normalizeAppId(appId))
            .map(each => ({ packageId: each.id, parsed: parsePackageId(each.id), sourceIds: [each.source] })));
    }

    public versions(candidate: CandidatePackage): Promise<readonly CandidateVersion[]> {
        const found = this.packages.find(each => each.id === candidate.packageId);
        return Promise.resolve(Object.keys(found?.versions ?? {}).map(text => ({ ...must(parseVersion(text)), text, sourceIds: [found?.source ?? ''] })));
    }

    public dependencies(candidate: CandidatePackage, version: CandidateVersion): Promise<readonly PackageDependencyInfo[]> {
        const found = this.packages.find(each => each.id === candidate.packageId);
        return Promise.resolve((found?.versions[version.text] ?? []).map(each => ({ packageId: each.id, range: must(parseRange(each.range)) })));
    }
}

const BASE_ID = WellKnownApp.baseApplication;
const CATALOG = new FakeCatalog([
    {
        id: 'ContiniaSoftware.ContiniaCore.symbols.4b915d7e-c02a-435f-85ab-649086c1e002',
        source: 'appsource',
        versions: {
            '27.0.0.1': [{ id: 'Microsoft.Application.symbols', range: '27.0.0' }],
            '27.4.0.442535': [{ id: 'Microsoft.Application.symbols', range: '27.0.0' }],
            '29.2.0.290884': [{ id: 'Microsoft.Application.symbols', range: '29.0.0' }],
        },
    },
    {
        id: 'Microsoft.Application.symbols',
        source: 'ms',
        versions: {
            '27.5.1.1': [
                { id: `Microsoft.BaseApplication.symbols.${BASE_ID}`, range: '[27.5.0.0,27.6.0.0)' },
                { id: 'Microsoft.Platform.symbols', range: '[27.0.0.0,27.1.0.0)' },
            ],
        },
    },
    {
        id: 'Microsoft.Application.DE.symbols',
        source: 'ms',
        versions: {
            '27.5.1.1': [
                { id: `Microsoft.BaseApplication.DE.symbols.${BASE_ID}`, range: '[27.5.0.0,27.6.0.0)' },
                { id: 'Microsoft.Platform.symbols', range: '[27.0.0.0,27.1.0.0)' },
            ],
        },
    },
    { id: `Microsoft.BaseApplication.symbols.${BASE_ID}`, source: 'ms', versions: { '27.5.1.1': [], '27.6.0.1': [] } },
    { id: `Microsoft.BaseApplication.DE.symbols.${BASE_ID}`, source: 'ms', versions: { '27.5.1.1': [], '27.6.0.1': [] } },
    { id: `Microsoft.BaseApplication.DE.${BASE_ID}`, source: 'msapps', versions: { '27.5.1.1': [] } },
    { id: 'Microsoft.Platform.symbols', source: 'ms', versions: { '27.0.40000': [], '27.0.41000': [], '28.0.1': [] } },
]);

const OPTIONS: ResolveOptions = {
    country: undefined,
    preferSource: false,
    includeDependencies: true,
    select: { behaviour: VersionBehaviour.highestMinor, exactFirst: true, sameMajorFallback: true, includePrerelease: false },
};

function requirement(appId: string, name: string, min: string): Requirement {
    return { appId, name, publisher: '', range: rangeFromMinimum(min), origin: { kind: OriginKind.dependency, label: 'Sales Ext', appKey: 'app' } };
}

describe('resolve', () => {
    it('downloads the newest version in the same major and walks the dependency tree across sources', async () => {
        const result = await resolve([requirement('4b915d7e-c02a-435f-85ab-649086c1e002', 'Continia Core', '27.0.0.0')], {
            installed: [],
            workspaceApps: [],
            catalog: CATALOG,
            options: OPTIONS,
        });
        expect(result.unresolved).toEqual([]);
        const plan = result.downloads.map(each => `${each.candidate.packageId}@${each.version.text}`).sort();
        expect(plan).toEqual([
            'ContiniaSoftware.ContiniaCore.symbols.4b915d7e-c02a-435f-85ab-649086c1e002@27.4.0.442535',
            'Microsoft.Application.symbols@27.5.1.1',
            `Microsoft.BaseApplication.symbols.${BASE_ID}@27.5.1.1`,
            'Microsoft.Platform.symbols@27.0.41000',
        ]);
    });

    it('takes the locked version when it still satisfies the requirement', async () => {
        const core = '4b915d7e-c02a-435f-85ab-649086c1e002';
        const preferred = new Map([[core, must(parseVersion('27.0.0.1'))], [WellKnownApp.platform, must(parseVersion('27.0.40000'))]]);
        const result = await resolve([requirement(core, 'Continia Core', '27.0.0.0')], { installed: [], workspaceApps: [], catalog: CATALOG, options: OPTIONS, preferred });
        const plan = result.downloads.map(each => `${each.candidate.packageId}@${each.version.text}`).sort();
        expect(plan).toContain(`ContiniaSoftware.ContiniaCore.symbols.${core}@27.0.0.1`);
        expect(plan).toContain('Microsoft.Platform.symbols@27.0.40000');
        const tooOld = await resolve([requirement(core, 'Continia Core', '27.4.0.0')], { installed: [], workspaceApps: [], catalog: CATALOG, options: OPTIONS, preferred });
        expect(tooOld.downloads.find(each => each.appId === core)?.version.text).toBe('27.4.0.442535');
    });

    it('picks the country variants for the whole Microsoft tree', async () => {
        const result = await resolve([requirement(WellKnownApp.application, 'Application', '27.0.0.0')], {
            installed: [],
            workspaceApps: [],
            catalog: CATALOG,
            options: { ...OPTIONS, country: 'de' },
        });
        expect(result.downloads.map(each => each.candidate.packageId).sort()).toEqual([
            'Microsoft.Application.DE.symbols',
            `Microsoft.BaseApplication.DE.symbols.${BASE_ID}`,
            'Microsoft.Platform.symbols',
        ]);
    });

    it('prefers the full app with source when the same version exists', async () => {
        const result = await resolve([requirement(WellKnownApp.application, 'Application', '27.0.0.0')], {
            installed: [],
            workspaceApps: [],
            catalog: CATALOG,
            options: { ...OPTIONS, country: 'DE', preferSource: true },
        });
        const base = result.downloads.find(each => each.appId === BASE_ID);
        expect(base?.candidate.packageId).toBe(`Microsoft.BaseApplication.DE.${BASE_ID}`);
        expect(base?.version.text).toBe('27.5.1.1');
    });

    it('reuses what the cache already has', async () => {
        const platform = must(parseVersion('27.0.40000.0'));
        const result = await resolve([requirement(WellKnownApp.platform, 'System', '27.0.0.0')], {
            installed: [{
                key: 'file:///c/System.app',
                cacheKey: 'file:///c',
                fileName: 'System.app',
                appId: WellKnownApp.platform,
                name: 'System',
                publisher: 'Microsoft',
                version: platform,
                versionText: '27.0.40000.0',
                requirements: [],
                hasSource: false,
                format: 'app',
                size: 1,
                mtime: 1,
            }],
            workspaceApps: [],
            catalog: CATALOG,
            options: OPTIONS,
        });
        expect(result.downloads).toEqual([]);
    });

    it('keeps Microsoft apps on the version of the chosen Application', async () => {
        const icb = '58623bfa-0559-4bc2-ae1c-0979c29fd9e0';
        const catalog = new FakeCatalog([
            { id: 'Contoso.Connector.symbols.12345678-0000-0000-0000-000000000001', source: 'as', versions: { '1.0.0.0': [{ id: `Microsoft.IntelligentCloudBase.symbols.${icb}`, range: '24.0.0' }] } },
            { id: `Microsoft.IntelligentCloudBase.symbols.${icb}`, source: 'ms', versions: { '24.5.1.1': [], '27.5.1.1': [], '27.6.0.1': [] } },
            { id: 'Microsoft.Application.symbols', source: 'ms', versions: { '27.5.1.1': [] } },
        ]);
        const result = await resolve([
            requirement(WellKnownApp.application, 'Application', '27.0.0.0'),
            requirement('12345678-0000-0000-0000-000000000001', 'Connector', '1.0.0.0'),
        ], { installed: [], workspaceApps: [], catalog, options: OPTIONS });
        expect(result.downloads.find(each => each.appId === icb)?.version.text).toBe('27.5.1.1');
    });

    it('reports what no source has', async () => {
        const result = await resolve([requirement('99999999-0000-0000-0000-000000000000', 'Ghost', '1.0.0.0')], {
            installed: [],
            workspaceApps: [],
            catalog: CATALOG,
            options: OPTIONS,
        });
        expect(result.unresolved).toEqual([expect.objectContaining({ name: 'Ghost', reason: 'not found on any package source' })]);
    });

    it('resolves the dependencies of an explicitly chosen package', async () => {
        const candidate = must((await CATALOG.candidates('4b915d7e-c02a-435f-85ab-649086c1e002'))[0]);
        const version = must([...await CATALOG.versions(candidate)].sort(compareVersions).at(-1));
        const result = await resolve([], { installed: [], workspaceApps: [], catalog: CATALOG, options: OPTIONS }, [{
            appId: '4b915d7e-c02a-435f-85ab-649086c1e002',
            name: 'Continia Core',
            publisher: 'Continia Software',
            candidate,
            version,
            requiredBy: [{ kind: OriginKind.explicit, label: 'Download' }],
        }]);
        expect(result.downloads.map(each => each.name)).toContain('Continia Core');
        expect(result.unresolved.map(each => each.reason)).toEqual([expect.stringContaining('no version ≥ 29.0.0.0')]);
    });
});

describe('chooseVariant', () => {
    it('falls back to W1 when the country has no variant', async () => {
        const candidates = await CATALOG.candidates('4b915d7e-c02a-435f-85ab-649086c1e002');
        expect(chooseVariant(candidates, 'DE').primary?.packageId).toBe('ContiniaSoftware.ContiniaCore.symbols.4b915d7e-c02a-435f-85ab-649086c1e002');
    });
});
