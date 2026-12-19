import { describe, expect, it } from 'vitest';

import { folderFileSystem, folderUri } from '../../extension/sources/folderSource';
import { Uri, setFiles, workspace } from '../__mocks__/vscode';

describe('folder sources', () => {
    it('reads relative folders from the first workspace folder', () => {
        workspace.workspaceFolders = [{ uri: Uri.file('/repo'), name: 'repo', index: 0 }];
        expect(folderUri('./packages/bc').path).toBe('/repo/packages/bc');
        expect(folderUri('..\\shared').path).toBe('/shared');
        expect(folderUri('file:///mnt/share/bc').path).toBe('/mnt/share/bc');
        expect(folderUri('/mnt/share/bc').path).toBe('/mnt/share/bc');
        workspace.workspaceFolders = [];
    });

    it('lists and reads files below the folder', async () => {
        setFiles({ '/share/bc/apps/a.app': 'app', '/share/bc/b.nupkg': 'nupkg' });
        const fs = folderFileSystem(Uri.file('/share/bc'));
        expect(await fs.list([])).toEqual([{ name: 'apps', directory: true }, { name: 'b.nupkg', directory: false }]);
        expect(new TextDecoder().decode(await fs.read(['apps', 'a.app']))).toBe('app');
    });
});
