import * as vscode from 'vscode';

import { isFolderLocation } from '../feeds/folderFeed';
import { AuthMethod } from '../feeds/nugetSource';
import { SETTINGS_SECTION } from '../services/settings';

interface Pick<T> extends vscode.QuickPickItem {
    readonly value: T;
}

const AUTH_PICKS: readonly Pick<AuthMethod>[] = [
    { label: 'User name and password or token', description: 'Azure DevOps or GitHub personal access token, API key, …', value: AuthMethod.basic },
    { label: 'Microsoft account in VS Code', description: 'Azure DevOps feeds', value: AuthMethod.microsoft },
    { label: 'GitHub account in VS Code', description: 'GitHub Packages', value: AuthMethod.github },
    { label: 'Browser', description: 'Azure Artifacts Credential Provider', value: AuthMethod.browser },
];

export async function addSource(): Promise<string | undefined> {
    const kind = await vscode.window.showQuickPick<Pick<'public' | 'private' | 'folder'>>([
        { label: 'Public source', description: 'No sign-in needed', value: 'public' },
        { label: 'Private source', description: 'Needs sign-in', value: 'private' },
        { label: 'Folder', description: 'A local or shared folder with .nupkg or .app files', value: 'folder' },
    ], { title: 'Add package source' });
    if (!kind) {
        return undefined;
    }
    const url = kind.value === 'folder' ? await pickFolder() : (await vscode.window.showInputBox({
        title: 'Add package source',
        prompt: 'URL of the NuGet v3 service index',
        placeHolder: 'https://pkgs.dev.azure.com/contoso/_packaging/bc-apps/nuget/v3/index.json',
        ignoreFocusOut: true,
        validateInput: value => (/^https?:\/\/\S+$/i.test(value.trim()) ? undefined : 'Enter an http(s) URL'),
    }))?.trim();
    if (!url) {
        return undefined;
    }
    const name = (await vscode.window.showInputBox({ title: 'Add package source', prompt: 'Name', value: suggestName(url), ignoreFocusOut: true }))?.trim();
    if (name === undefined) {
        return undefined;
    }
    const entry: Record<string, unknown> = { name: name || url, url };
    if (kind.value === 'private') {
        const authentication = await vscode.window.showQuickPick(AUTH_PICKS, { title: 'How do you sign in to this source?' });
        if (!authentication) {
            return undefined;
        }
        entry.authentication = authentication.value;
        if (authentication.value === AuthMethod.basic) {
            const username = await vscode.window.showInputBox({ title: 'Add package source', prompt: 'User name (optional, asked for at sign-in otherwise)', ignoreFocusOut: true });
            if (username) {
                entry.username = username;
            }
        } else if (authentication.value === AuthMethod.microsoft) {
            const tenant = await vscode.window.showInputBox({ title: 'Add package source', prompt: 'Microsoft Entra tenant ID or domain (optional)', ignoreFocusOut: true });
            if (tenant) {
                entry.tenant = tenant;
            }
        }
    }
    const target = await vscode.window.showQuickPick<Pick<vscode.ConfigurationTarget>>([
        { label: 'User settings', description: 'Available in every workspace', value: vscode.ConfigurationTarget.Global },
        { label: 'Workspace settings', description: 'Shared with everyone who opens this workspace', value: vscode.ConfigurationTarget.Workspace },
    ], { title: 'Where should the source be saved?' });
    if (!target) {
        return undefined;
    }
    const key = kind.value === 'private' && !isFolderLocation(url) ? 'feeds.private' : 'feeds.public';
    const configuration = vscode.workspace.getConfiguration(SETTINGS_SECTION);
    const inspected = configuration.inspect<unknown[]>(key);
    const current = target.value === vscode.ConfigurationTarget.Global
        ? inspected?.globalValue ?? inspected?.defaultValue ?? []
        : inspected?.workspaceValue ?? inspected?.globalValue ?? inspected?.defaultValue ?? [];
    await configuration.update(key, [...current, entry], target.value);
    return url;
}

export async function resetSources(): Promise<void> {
    const reset = 'Reset';
    const choice = await vscode.window.showWarningMessage(
        'Reset the public package sources to the Microsoft defaults? Your own public sources in user and workspace settings are removed; private sources stay.',
        { modal: true },
        reset,
    );
    if (choice !== reset) {
        return;
    }
    const configuration = vscode.workspace.getConfiguration(SETTINGS_SECTION);
    await configuration.update('feeds.public', undefined, vscode.ConfigurationTarget.Global);
    if (configuration.inspect('feeds.public')?.workspaceValue !== undefined) {
        await configuration.update('feeds.public', undefined, vscode.ConfigurationTarget.Workspace);
    }
}

async function pickFolder(): Promise<string | undefined> {
    const picked = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, title: 'Folder with .nupkg or .app files', openLabel: 'Add Folder' });
    return picked?.[0]?.fsPath;
}

function suggestName(url: string): string {
    if (isFolderLocation(url)) {
        return url.split(/[\\/]+/).filter(Boolean).at(-1) ?? url;
    }
    const packaging = /_packaging\/([^/]+)/i.exec(url)?.[1];
    if (packaging) {
        return packaging;
    }
    const github = /nuget\.pkg\.github\.com\/([^/]+)/i.exec(url)?.[1];
    if (github) {
        return `GitHub ${github}`;
    }
    try {
        return new URL(url).host;
    } catch {
        return url;
    }
}
