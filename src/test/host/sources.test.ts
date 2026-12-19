import { describe, expect, it } from 'vitest';

import { parseCredentials } from '../../extension/node/credentialProvider';
import { readSettings } from '../../extension/services/settings';
import { buildDescriptors } from '../../extension/sources/sourceRegistry';
import { setConfiguration } from '../__mocks__/vscode';

import type { AlSettings } from '../../extension/services/alSettings';

const MS = 'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging/MSSymbols/nuget/v3/index.json';
const NO_AL: AlSettings = { packageCachePaths: ['./.alpackages'], symbolsCountryRegion: undefined, nugetFeeds: [], useOnlyCustomFeeds: false, enforceMinorVersion: false };

describe('readSettings', () => {
    it('falls back to defaults for wrong types', () => {
        setConfiguration({ 'alpm.appJson.searchDepth': 'deep', 'alpm.dependencyVersion': 'newest', 'alpm.cache.maxSizeMB': 1 });
        const settings = readSettings();
        expect(settings.searchDepth).toBe(2);
        expect(settings.dependencyVersion).toBe('followAl');
        expect(settings.cacheMaxSizeMB).toBe(256);
        expect(settings.preferSource).toBe(true);
    });

    it('reads private feeds and drops entries without a valid sign-in method', () => {
        setConfiguration({
            'alpm.feeds.private': [
                { name: 'Contoso', url: 'https://pkgs.dev.azure.com/contoso/_packaging/apps/nuget/v3/index.json', authentication: 'microsoft', tenant: 'contoso.com' },
                { name: 'Broken', url: 'https://example.com/index.json', authentication: 'magic' },
                { name: 'No URL', authentication: 'basic' },
            ],
        }, 'workspace');
        const feeds = readSettings().privateFeeds;
        expect(feeds).toHaveLength(1);
        expect(feeds[0]).toMatchObject({ name: 'Contoso', authentication: 'microsoft', tenant: 'contoso.com', fromWorkspace: true, browse: true, restore: true });
    });
});

describe('buildDescriptors', () => {
    it('orders private, public and AL feeds, drops duplicates and disabled feeds', () => {
        setConfiguration({
            'alpm.feeds.public': [
                { name: 'Microsoft Symbols', url: MS },
                { name: 'Off', url: 'https://off.example.com/index.json', enabled: false },
            ],
            'alpm.feeds.private': [{ name: 'Mine', url: 'https://nuget.pkg.github.com/contoso/index.json', authentication: 'github' }],
        });
        const descriptors = buildDescriptors(readSettings(), { ...NO_AL, nugetFeeds: [`${MS}/`, 'https://pkgs.dev.azure.com/contoso/_packaging/public'] });
        expect(descriptors.map(each => [each.name, each.kind])).toEqual([
            ['Mine', 'private'],
            ['Microsoft Symbols', 'public'],
            ['public', 'al'],
        ]);
        expect(new Set(descriptors.map(each => each.id)).size).toBe(3);
    });

    it('honours al.useOnlyCustomFeeds by skipping the Microsoft defaults', () => {
        setConfiguration({ 'alpm.feeds.public': [{ name: 'Microsoft Symbols', url: MS }] });
        const descriptors = buildDescriptors(readSettings(), { ...NO_AL, nugetFeeds: ['https://feed.example.com/v3/index.json'], useOnlyCustomFeeds: true });
        expect(descriptors.map(each => each.url)).toEqual(['https://feed.example.com/v3/index.json']);
    });
});

describe('parseCredentials', () => {
    it('reads the stand-alone JSON output of the credential provider', () => {
        expect(parseCredentials('{"Username":"VssSessionToken","Password":"secret"}\n')).toEqual({ username: 'VssSessionToken', password: 'secret' });
        expect(parseCredentials('noise\n{"username":"a","password":""}')).toBeUndefined();
        expect(parseCredentials('not json')).toBeUndefined();
    });
});
