import * as vscode from 'vscode';

export interface AlSettings {
    readonly packageCachePaths: readonly string[];
    readonly symbolsCountryRegion: string | undefined;
    readonly nugetFeeds: readonly string[];
    readonly useOnlyCustomFeeds: boolean;
    readonly enforceMinorVersion: boolean;
}

export const DEFAULT_PACKAGE_CACHE_PATH = './.alpackages';

export function readAlSettings(scope?: vscode.ConfigurationScope): AlSettings {
    const configuration = vscode.workspace.getConfiguration('al', scope);
    const cachePath: unknown = configuration.get('packageCachePath');
    const paths = typeof cachePath === 'string'
        ? [cachePath]
        : Array.isArray(cachePath) ? cachePath.filter((each): each is string => typeof each === 'string') : [];
    const country: unknown = configuration.get('symbolsCountryRegion');
    const feeds: unknown = configuration.get('nugetFeeds');
    return {
        packageCachePaths: paths.map(each => each.trim()).filter(each => each !== '').length > 0
            ? paths.map(each => each.trim()).filter(each => each !== '')
            : [DEFAULT_PACKAGE_CACHE_PATH],
        symbolsCountryRegion: typeof country === 'string' && country.trim() !== '' ? country.trim() : undefined,
        nugetFeeds: Array.isArray(feeds) ? feeds.filter((each): each is string => typeof each === 'string' && each.trim() !== '').map(each => each.trim()) : [],
        useOnlyCustomFeeds: configuration.get('useOnlyCustomFeeds') === true,
        enforceMinorVersion: configuration.get('globalSourcesEnforceMinorVersion') === true,
    };
}

export function affectsAlSettings(event: vscode.ConfigurationChangeEvent): boolean {
    return event.affectsConfiguration('al.packageCachePath')
        || event.affectsConfiguration('al.symbolsCountryRegion')
        || event.affectsConfiguration('al.nugetFeeds')
        || event.affectsConfiguration('al.useOnlyCustomFeeds')
        || event.affectsConfiguration('al.globalSourcesEnforceMinorVersion');
}

export function resolveCachePath(appFolder: vscode.Uri, path: string): vscode.Uri {
    const normalized = path.replace(/\$\{workspaceFolder\}/g, vscode.workspace.getWorkspaceFolder(appFolder)?.uri.fsPath ?? appFolder.fsPath);
    if (/^([a-zA-Z]:[\\/]|[\\/]{2}|\/)/.test(normalized)) {
        return vscode.Uri.file(normalized);
    }
    return vscode.Uri.joinPath(appFolder, normalized.replace(/\\/g, '/'));
}
