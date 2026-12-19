import { describe, expect, it } from 'vitest';

import { FOLDER_FEED_INDEX, FolderFeed, isFolderLocation } from '../../extension/feeds/folderFeed';
import { HttpClient } from '../../extension/feeds/http';
import { NuGetSource, SourceKind } from '../../extension/feeds/nugetSource';
import { readAppFile } from '../../extension/formats/appFile';
import { readNupkg } from '../../extension/formats/nupkg';
import { buildAppFile, buildNupkg } from '../support/builders';

import type { FolderFileSystem } from '../../extension/feeds/folderFeed';

const LIBRARY = '11111111-2222-3333-4444-555555555555';
const REPORTS = '11111111-2222-3333-4444-666666666666';
const LIBRARY_PACKAGE = `Contoso.ContosoLibrary.symbols.${LIBRARY}`;
const REPORTS_PACKAGE = `Contoso.ContosoReports.${REPORTS}`;

function memoryFolder(files: Record<string, Uint8Array>): FolderFileSystem & { reads: string[] } {
    const reads: string[] = [];
    return {
        reads,
        list: (path) => {
            const prefix = path.length > 0 ? `${path.join('/')}/` : '';
            const children = new Map<string, boolean>();
            for (const file of Object.keys(files).filter(each => each.startsWith(prefix))) {
                const [name, ...rest] = file.slice(prefix.length).split('/');
                if (name) {
                    children.set(name, rest.length > 0);
                }
            }
            return Promise.resolve([...children].map(([name, directory]) => ({ name, directory })));
        },
        read: (path) => {
            const file = path.join('/');
            reads.push(file);
            const bytes = files[file];
            return bytes ? Promise.resolve(bytes) : Promise.reject(new Error(`${file} not found`));
        },
    };
}

const reportsApp = buildAppFile({
    id: REPORTS,
    name: 'Contoso Reports',
    publisher: 'Contoso',
    version: '2.0.0.0',
    application: '27.0.0.0',
    platform: '27.0.0.0',
    dependencies: [{ id: LIBRARY, name: 'Contoso Library', publisher: 'Contoso', minVersion: '1.0.0.0' }],
});
const libraryNupkg = buildNupkg({ id: LIBRARY_PACKAGE, version: '1.0.0', title: 'Contoso Library', dependencies: [{ id: 'Microsoft.Application.symbols', version: '[27.0.0, )' }] });

function folderSource(files: Record<string, Uint8Array>) {
    const fs = memoryFolder(files);
    const feed = new FolderFeed(fs);
    const source = new NuGetSource(
        { id: 'folder', name: 'Share', url: '\\\\server\\share\\bc', kind: SourceKind.public, authentication: undefined, browse: true, restore: true, fromWorkspace: false },
        new HttpClient({ userAgent: 'test', retries: 0, fetch: feed.fetch }),
        undefined,
        FOLDER_FEED_INDEX,
    );
    return { source, fs };
}

describe('isFolderLocation', () => {
    it('tells folders from feed URLs', () => {
        expect(isFolderLocation('C:\\BC\\packages')).toBe(true);
        expect(isFolderLocation('/mnt/share/bc')).toBe(true);
        expect(isFolderLocation('\\\\server\\share')).toBe(true);
        expect(isFolderLocation('file:///mnt/share')).toBe(true);
        expect(isFolderLocation(' https://feed.example/index.json')).toBe(false);
    });
});

describe('a folder source', () => {
    const files = {
        'nupkgs/contoso.library/1.0.0/contoso.library.1.0.0.nupkg': libraryNupkg,
        'Contoso_Contoso Reports_2.0.0.0.app': reportsApp,
        'readme.txt': new TextEncoder().encode('not a package'),
        'broken.app': new TextEncoder().encode('not an app'),
    };

    it('lists the .nupkg and .app files in it as packages', async () => {
        const { source } = folderSource(files);
        const packages = await source.listAll();
        expect(packages.map(each => [each.id, each.title, each.version]).sort()).toEqual([
            [REPORTS_PACKAGE, 'Contoso Reports', '2.0.0.0'],
            [LIBRARY_PACKAGE, 'Contoso Library', '1.0.0'],
        ].sort());
        expect((await source.search('reports')).map(each => each.id)).toEqual([REPORTS_PACKAGE]);
        expect(await source.versions(LIBRARY_PACKAGE)).toEqual(['1.0.0']);
    });

    it('describes the dependencies of an app file like a package would', async () => {
        const { source } = folderSource(files);
        const [entry] = await source.registration(REPORTS_PACKAGE);
        expect(entry?.dependencies).toEqual([
            { id: 'Microsoft.Application.symbols', range: '[27.0.0.0, )' },
            { id: 'Microsoft.Platform.symbols', range: '[27.0.0.0, )' },
            { id: `Contoso.ContosoLibrary.${LIBRARY}`, range: '[1.0.0.0, )' },
        ]);
        expect((await source.nuspec(REPORTS_PACKAGE, '2.0.0.0'))?.title).toBe('Contoso Reports');
    });

    it('downloads a .nupkg as it is and wraps an .app file in a package', async () => {
        const { source } = folderSource(files);
        expect(await source.download(LIBRARY_PACKAGE, '1.0.0')).toEqual(libraryNupkg);
        const wrapped = readNupkg(await source.download(REPORTS_PACKAGE, '2.0.0.0'));
        expect(wrapped.nuspec?.id).toBe(REPORTS_PACKAGE);
        expect(readAppFile(wrapped.appBytes ?? new Uint8Array()).manifest?.name).toBe('Contoso Reports');
        await expect(source.download(REPORTS_PACKAGE, '9.0.0.0')).rejects.toThrow();
    });

    it('reads the folder once for a burst of requests', async () => {
        const { source, fs } = folderSource(files);
        await source.listAll();
        await source.versions(LIBRARY_PACKAGE);
        await source.registration(REPORTS_PACKAGE);
        expect(fs.reads.filter(each => each.endsWith('.app')).length).toBe(2);
    });
});
