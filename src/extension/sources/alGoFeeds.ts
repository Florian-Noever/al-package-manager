import * as vscode from 'vscode';

import { ALGO_FOLDER, ALGO_PROJECT_SETTINGS, ALGO_REPOSITORY_SETTINGS, mergeAlGoFeeds, trustedFeedsFromAlGoSettings } from '../core/alGo';

import type { AlGoFeed } from '../core/alGo';

export const ALGO_SETTINGS_GLOB = `{${ALGO_REPOSITORY_SETTINGS},**/${ALGO_FOLDER}/${ALGO_PROJECT_SETTINGS}}`;

export async function readAlGoFeeds(): Promise<AlGoFeed[]> {
    if (!vscode.workspace.isTrusted || (vscode.workspace.workspaceFolders ?? []).length === 0) {
        return [];
    }
    const files = await vscode.workspace.findFiles(ALGO_SETTINGS_GLOB, '**/node_modules/**', 100);
    const lists = await Promise.all(files.map(file => Promise.resolve(vscode.workspace.fs.readFile(file))
        .then(bytes => trustedFeedsFromAlGoSettings(new TextDecoder().decode(bytes)), () => [])));
    return mergeAlGoFeeds(lists);
}
