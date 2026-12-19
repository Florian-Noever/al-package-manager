import * as vscode from 'vscode';

import { ALGO_FOLDER, ALGO_PROJECT_SETTINGS, appFoldersFromAlGoSettings } from '../core/alGo';

export const APP_JSON = 'app.json';

export async function findAppJsonFiles(
    folders: readonly vscode.WorkspaceFolder[],
    depth: number,
    exclude: readonly string[],
): Promise<vscode.Uri[]> {
    const excluded = new Set(exclude.map(name => name.toLowerCase()));
    const found = new Map<string, vscode.Uri>();
    const add = (uri: vscode.Uri): void => {
        found.set(uri.toString(), uri);
    };

    const walk = async (folder: vscode.Uri, level: number): Promise<void> => {
        let entries: [string, vscode.FileType][];
        try {
            entries = await vscode.workspace.fs.readDirectory(folder);
        } catch {
            return;
        }
        const children: Promise<void>[] = [];
        for (const [name, type] of entries) {
            if ((type & vscode.FileType.File) !== 0 && name.toLowerCase() === APP_JSON) {
                add(vscode.Uri.joinPath(folder, name));
            } else if ((type & vscode.FileType.Directory) !== 0 && name.toLowerCase() === ALGO_FOLDER.toLowerCase()) {
                children.push(alGoApps(folder, name).then(apps => apps.forEach(add)));
            } else if ((type & vscode.FileType.Directory) !== 0 && level < depth && !excluded.has(name.toLowerCase())) {
                children.push(walk(vscode.Uri.joinPath(folder, name), level + 1));
            }
        }
        await Promise.all(children);
    };

    await Promise.all(folders.map(folder => walk(folder.uri, 0)));
    return [...found.values()].sort((a, b) => a.toString().localeCompare(b.toString()));
}

async function alGoApps(project: vscode.Uri, settingsFolder: string): Promise<vscode.Uri[]> {
    let text: string;
    try {
        text = new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(project, settingsFolder, ALGO_PROJECT_SETTINGS)));
    } catch {
        return [];
    }
    const candidates = appFoldersFromAlGoSettings(text).map(folder => vscode.Uri.joinPath(project, ...folder.split('/'), APP_JSON));
    const existing = await Promise.all(candidates.map(candidate => isFile(candidate)));
    return candidates.filter((_, index) => existing[index]);
}

export async function findAppJsonUpwards(document: vscode.Uri): Promise<vscode.Uri | undefined> {
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(document);
    if (!workspaceFolder) {
        return undefined;
    }
    const root = workspaceFolder.uri.path.replace(/\/+$/, '');
    let folder = vscode.Uri.joinPath(document, '..');
    for (;;) {
        const candidate = vscode.Uri.joinPath(folder, APP_JSON);
        if (await isFile(candidate)) {
            return candidate;
        }
        const path = folder.path.replace(/\/+$/, '');
        if (path === root || path.length <= root.length || !path.includes('/')) {
            return undefined;
        }
        folder = vscode.Uri.joinPath(folder, '..');
    }
}

async function isFile(uri: vscode.Uri): Promise<boolean> {
    try {
        return ((await vscode.workspace.fs.stat(uri)).type & vscode.FileType.File) !== 0;
    } catch {
        return false;
    }
}
