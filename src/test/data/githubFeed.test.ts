import { describe, expect, it } from 'vitest';

import { HttpClient } from '../../extension/feeds/http';
import { NuGetSource, SourceKind, githubApiFor } from '../../extension/feeds/nugetSource';
import { nuspecXml } from '../support/builders';

const LIBRARY = 'Contoso.ContosoLibrary.symbols.11111111-2222-3333-4444-555555555555';
const REPORTS = 'Contoso.ContosoReports.symbols.11111111-2222-3333-4444-666666666666';
const FEED = 'https://nuget.pkg.github.com/contoso/index.json';

function githubFeed(packageNames: readonly string[], ownerType = 'Organization') {
    const requested: string[] = [];
    const authorized: string[] = [];
    const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
    const fetch = (input: string | URL | Request): Promise<Response> => {
        const url = new URL(input instanceof Request ? input.url : input);
        requested.push(url.href);
        if (url.href === FEED) {
            return Promise.resolve(json({
                version: '3.0.0',
                resources: [
                    { '@id': 'https://nuget.pkg.github.com/contoso/query', '@type': 'SearchQueryService' },
                    { '@id': 'https://nuget.pkg.github.com/contoso/download', '@type': 'PackageBaseAddress/3.0.0' },
                ],
            }));
        }
        if (url.pathname === '/users/contoso') {
            return Promise.resolve(json({ login: 'contoso', type: ownerType }));
        }
        if (url.pathname.endsWith('/contoso/packages')) {
            const page = Number(url.searchParams.get('page'));
            const size = Number(url.searchParams.get('per_page'));
            return Promise.resolve(json(packageNames.slice((page - 1) * size, page * size).map(name => ({ name, package_type: 'nuget' }))));
        }
        const versions = /^\/contoso\/download\/([^/]+)\/index\.json$/.exec(url.pathname);
        if (versions) {
            return Promise.resolve(json({ versions: ['1.0.0', '2.0.0-beta', '1.5.0'] }));
        }
        const nuspec = /^\/contoso\/download\/([^/]+)\/([^/]+)\/[^/]+\.nuspec$/.exec(url.pathname);
        if (nuspec?.[1] && nuspec[2]) {
            const id = packageNames.find(name => name.toLowerCase() === nuspec[1]) ?? nuspec[1];
            return Promise.resolve(new Response(nuspecXml({ id, version: nuspec[2], title: id.split('.')[1] ?? id, authors: 'Contoso' }), { status: 200 }));
        }
        return Promise.resolve(new Response('not found', { status: 404 }));
    };
    const source = new NuGetSource(
        { id: 'gh', name: 'GitHub', url: FEED, kind: SourceKind.private, authentication: 'github', browse: true, restore: true, fromWorkspace: false },
        new HttpClient({ userAgent: 'test', retries: 0, fetch }),
        (url) => {
            authorized.push(url.origin);
            return Promise.resolve({ Authorization: 'Bearer token' });
        },
    );
    return { source, requested, authorized };
}

describe('githubApiFor', () => {
    it('finds the REST API and the owner of a GitHub feed', () => {
        expect(githubApiFor(FEED)).toEqual({ base: 'https://api.github.com', owner: 'contoso' });
        expect(githubApiFor('https://nuget.contoso-eu.ghe.com/team/index.json')).toEqual({ base: 'https://api.contoso-eu.ghe.com', owner: 'team' });
        expect(githubApiFor('https://pkgs.dev.azure.com/contoso/_packaging/bc/nuget/v3/index.json')).toBeUndefined();
    });
});

describe('a GitHub Packages source', () => {
    it('lists packages through the REST API instead of the NuGet search', async () => {
        const { source, requested, authorized } = githubFeed([LIBRARY, REPORTS]);
        const packages = await source.listAll();
        expect(packages.map(each => [each.id, each.title, each.version])).toEqual([
            [LIBRARY, 'ContosoLibrary', '1.5.0'],
            [REPORTS, 'ContosoReports', '1.5.0'],
        ]);
        expect(packages[0]?.versions).toEqual(['1.0.0', '1.5.0']);
        expect(requested.some(url => url.includes('/query'))).toBe(false);
        expect(requested).toContain('https://api.github.com/orgs/contoso/packages?package_type=nuget&per_page=100&page=1');
        expect(new Set(authorized)).toEqual(new Set(['https://api.github.com', 'https://nuget.pkg.github.com']));
    });

    it('pages through the listing and asks for a user account\'s packages', async () => {
        const names = Array.from({ length: 150 }, (_, index) => `Contoso.App${index}.symbols.00000000-0000-0000-0000-${index.toString().padStart(12, '0')}`);
        const { source, requested } = githubFeed(names, 'User');
        expect(await source.listAll()).toHaveLength(150);
        expect(requested.filter(url => url.includes('/users/contoso/packages')).length).toBe(2);
    });

    it('filters searches by package ID and reuses the listing', async () => {
        const { source, requested } = githubFeed([LIBRARY, REPORTS]);
        expect((await source.search('reports')).map(each => each.id)).toEqual([REPORTS]);
        expect((await source.search('11111111-2222-3333-4444-555555555555')).map(each => each.id)).toEqual([LIBRARY]);
        expect(requested.filter(url => url.includes('/packages?')).length).toBe(1);
    });
});
