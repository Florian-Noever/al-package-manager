import { describe, expect, it } from 'vitest';

import { appFoldersFromAlGoSettings } from '../../extension/core/alGo';
import { findAppJsonFiles } from '../../extension/workspace/appDiscovery';
import { Uri, setFiles } from '../__mocks__/vscode';

import type * as vscode from 'vscode';

const APP = '{ "id": "11111111-2222-3333-4444-555555555555", "name": "App", "publisher": "Contoso", "version": "1.0.0.0" }';

function folder(path: string): vscode.WorkspaceFolder {
    return { uri: Uri.file(path), name: path, index: 0 };
}

async function found(depth: number): Promise<string[]> {
    return (await findAppJsonFiles([folder('/repo')], depth, ['.git', 'node_modules'])).map(uri => uri.path);
}

describe('appFoldersFromAlGoSettings', () => {
    it('reads app, test and performance test folders', () => {
        const settings = `{
            // AL-Go project settings
            "country": "us",
            "appFolders": ["App", ".\\\\Shared\\\\Core", "../Common/App/"],
            "testFolders": ["Test", "App"],
            "bcptTestFolders": ["Performance/*"],
        }`;
        expect(appFoldersFromAlGoSettings(settings)).toEqual(['App', 'Shared/Core', '../Common/App', 'Test']);
    });

    it('ignores settings that are not an object', () => {
        expect(appFoldersFromAlGoSettings('[]')).toEqual([]);
        expect(appFoldersFromAlGoSettings('not json')).toEqual([]);
    });
});

describe('findAppJsonFiles', () => {
    it('looks two folders deep and skips excluded folders', async () => {
        setFiles({
            '/repo/app.json': APP,
            '/repo/Project/App/app.json': APP,
            '/repo/Project/App/Deeper/app.json': APP,
            '/repo/node_modules/package/app.json': APP,
        });
        expect(await found(2)).toEqual(['/repo/app.json', '/repo/Project/App/app.json']);
        expect(await found(0)).toEqual(['/repo/app.json']);
    });

    it('finds the apps an AL-Go project lists, at any depth', async () => {
        setFiles({
            '/repo/.github/AL-Go-Settings.json': '{}',
            '/repo/Projects/Sales/.AL-Go/settings.json': '{ "appFolders": ["Apps/Sales/Main"], "testFolders": ["Apps/Sales/Test", "Missing"] }',
            '/repo/Projects/Sales/Apps/Sales/Main/app.json': APP,
            '/repo/Projects/Sales/Apps/Sales/Test/app.json': APP,
            '/repo/.AL-Go/settings.json': '{ "appFolders": ["Projects/Shared/Lib"] }',
            '/repo/Projects/Shared/Lib/app.json': APP,
        });
        expect(await found(2)).toEqual([
            '/repo/Projects/Sales/Apps/Sales/Main/app.json',
            '/repo/Projects/Sales/Apps/Sales/Test/app.json',
            '/repo/Projects/Shared/Lib/app.json',
        ]);
    });
});
