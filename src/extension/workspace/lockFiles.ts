import * as vscode from 'vscode';

import { LOCK_FILE, formatLockFile, lockedPackages, mergePreferred, preferredVersions } from '../core/lockFile';
import { readSettings } from '../services/settings';

import type { AlVersion } from '../../shared/alVersion';
import type { WorkspaceApp, WorkspaceModel } from './workspaceModel';

export function lockFileOf(app: WorkspaceApp): vscode.Uri {
    return vscode.Uri.joinPath(app.folder, LOCK_FILE);
}

export async function lockedVersions(apps: readonly WorkspaceApp[]): Promise<Map<string, AlVersion>> {
    const maps = await Promise.all(apps.filter(app => readSettings(app.folder).lockFile).map(app => Promise.resolve(vscode.workspace.fs.readFile(lockFileOf(app)))
        .then(bytes => preferredVersions(new TextDecoder().decode(bytes)), () => new Map<string, AlVersion>())));
    return mergePreferred(maps);
}

export async function writeLockFiles(model: WorkspaceModel, apps: readonly WorkspaceApp[] = model.apps, force = false): Promise<number> {
    let written = 0;
    for (const app of apps) {
        const analysis = model.analysis(app.key);
        if (!app.appJson || !analysis || (!force && !readSettings(app.folder).lockFile)) {
            continue;
        }
        const content = formatLockFile({ id: app.appJson.id, name: app.appJson.name }, lockedPackages(analysis));
        const uri = lockFileOf(app);
        const current = await Promise.resolve(vscode.workspace.fs.readFile(uri)).then(bytes => new TextDecoder().decode(bytes), () => undefined);
        if (current !== content) {
            await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(content));
            written++;
        }
    }
    return written;
}
