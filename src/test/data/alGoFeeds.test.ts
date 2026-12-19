import { describe, expect, it } from 'vitest';

import { mergeAlGoFeeds, trustedFeedsFromAlGoSettings } from '../../extension/core/alGo';
import { HttpClient } from '../../extension/feeds/http';
import { NuGetSource, SourceKind } from '../../extension/feeds/nugetSource';
import { packagePatternMatcher } from '../../shared/patterns';

describe('trustedFeedsFromAlGoSettings', () => {
    it('reads url, patterns and the token secret', () => {
        const settings = `{
            "trustedNuGetFeeds": [
                { "url": "https://pkgs.dev.azure.com/contoso/_packaging/bc/nuget/v3/index.json", "authTokenSecret": "NuGetContext", "patterns": ["Contoso.*"] },
                { "url": "https://nuget.pkg.github.com/contoso/index.json", "patterns": ["*"] },
                { "url": "http://insecure.example/index.json" },
                { "name": "no url" },
            ],
        }`;
        expect(trustedFeedsFromAlGoSettings(settings)).toEqual([
            { url: 'https://pkgs.dev.azure.com/contoso/_packaging/bc/nuget/v3/index.json', patterns: ['Contoso.*'], authTokenSecret: 'NuGetContext' },
            { url: 'https://nuget.pkg.github.com/contoso/index.json', patterns: [], authTokenSecret: undefined },
        ]);
        expect(trustedFeedsFromAlGoSettings('{ "appFolders": [] }')).toEqual([]);
    });

    it('merges the same feed from several settings files', () => {
        const url = 'https://pkgs.dev.azure.com/contoso/_packaging/bc/nuget/v3/index.json';
        const merged = mergeAlGoFeeds([
            [{ url, patterns: ['Contoso.*'], authTokenSecret: undefined }],
            [{ url: `${url.toUpperCase()}/`, patterns: ['Fabrikam.*'], authTokenSecret: 'Secret' }],
        ]);
        expect(merged).toEqual([{ url, patterns: ['Contoso.*', 'Fabrikam.*'], authTokenSecret: 'Secret' }]);
        expect(mergeAlGoFeeds([[{ url, patterns: ['Contoso.*'], authTokenSecret: undefined }], [{ url, patterns: [], authTokenSecret: undefined }]])[0]?.patterns).toEqual([]);
    });
});

describe('packagePatternMatcher', () => {
    it('matches package IDs case-insensitively with * and ?', () => {
        const matches = packagePatternMatcher(['Contoso.*', 'Fabrikam.App?.symbols.*']);
        expect(matches('contoso.library.symbols.11111111-2222-3333-4444-555555555555')).toBe(true);
        expect(matches('Fabrikam.App1.symbols.x')).toBe(true);
        expect(matches('Fabrikam.App12.symbols.x')).toBe(false);
        expect(matches('NotContoso.Library')).toBe(false);
        expect(packagePatternMatcher([])('anything')).toBe(true);
        expect(packagePatternMatcher(undefined)('anything')).toBe(true);
    });
});

describe('a source with patterns', () => {
    const FEED = 'https://feed.example/v3/index.json';
    const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
    const fetch = (input: string | URL | Request): Promise<Response> => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.href === FEED) {
            return Promise.resolve(json({ resources: [
                { '@id': 'https://feed.example/query', '@type': 'SearchQueryService' },
                { '@id': 'https://feed.example/flat/', '@type': 'PackageBaseAddress/3.0.0' },
            ] }));
        }
        if (url.pathname === '/query') {
            const first = url.searchParams.get('skip') === '0';
            return Promise.resolve(json({ data: first ? [{ id: 'Contoso.Library.symbols.1', version: '1.0.0' }, { id: 'Evil.Library.symbols.1', version: '9.0.0' }] : [] }));
        }
        return Promise.resolve(json({ versions: ['1.0.0'] }));
    };
    const source = new NuGetSource(
        { id: 'feed', name: 'Feed', url: FEED, kind: SourceKind.alGo, authentication: undefined, browse: true, restore: true, fromWorkspace: true, patterns: ['Contoso.*'] },
        new HttpClient({ userAgent: 'test', retries: 0, fetch }),
    );

    it('only lists and serves matching packages', async () => {
        expect((await source.search('library')).map(each => each.id)).toEqual(['Contoso.Library.symbols.1']);
        expect((await source.listAll()).map(each => each.id)).toEqual(['Contoso.Library.symbols.1']);
        expect(await source.versions('Evil.Library.symbols.1')).toEqual([]);
        expect(await source.versions('Contoso.Library.symbols.1')).toEqual(['1.0.0']);
        await expect(source.download('Evil.Library.symbols.1', '9.0.0')).rejects.toThrow('not trusted');
    });
});
