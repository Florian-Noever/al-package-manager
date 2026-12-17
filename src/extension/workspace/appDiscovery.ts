import * as vscode from 'vscode';

export const APP_JSON = 'app.json';

export async function findAppJsonFiles(
    folders: readonly vscode.WorkspaceFolder[],
    depth: number,
    exclude: readonly string[],
): Promise<vscode.Uri[]> {
    const excluded = new Set(exclude.map(name => name.toLowerCase()));
    const found: vscode.Uri[] = [];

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
                found.push(vscode.Uri.joinPath(folder, name));
            } else if ((type & vscode.FileType.Directory) !== 0 && level < depth && !excluded.has(name.toLowerCase())) {
                children.push(walk(vscode.Uri.joinPath(folder, name), level + 1));
            }
        }
        await Promise.all(children);
    };

    await Promise.all(folders.map(folder => walk(folder.uri, 0)));
    return found.sort((a, b) => a.toString().localeCompare(b.toString()));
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
