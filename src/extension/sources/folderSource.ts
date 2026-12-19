import * as vscode from 'vscode';

import type { FolderFileSystem } from '../feeds/folderFeed';

export function folderUri(location: string): vscode.Uri {
    const trimmed = location.trim();
    if (/^file:\/\//i.test(trimmed)) {
        return vscode.Uri.parse(trimmed);
    }
    const base = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (base && /^\.{1,2}([\\/]|$)/.test(trimmed)) {
        return vscode.Uri.joinPath(base, ...trimmed.split(/[\\/]+/).filter(Boolean));
    }
    return vscode.Uri.file(trimmed);
}

export function folderFileSystem(root: vscode.Uri): FolderFileSystem {
    return {
        list: async path => (await vscode.workspace.fs.readDirectory(vscode.Uri.joinPath(root, ...path)))
            .map(([name, type]) => ({ name, directory: (type & vscode.FileType.Directory) !== 0 })),
        read: async path => vscode.workspace.fs.readFile(vscode.Uri.joinPath(root, ...path)),
    };
}
