import * as vscode from 'vscode';

import { DependencyVersionSetting } from '../core/versionPolicy';
import { AuthMethod } from '../feeds/nugetSource';

export const SETTINGS_SECTION = 'alpm';

export interface FeedSetting {
    readonly name: string;
    readonly url: string;
    readonly enabled: boolean;
    readonly browse: boolean;
    readonly restore: boolean;
    readonly fromWorkspace: boolean;
    readonly patterns: readonly string[];
}

export interface PrivateFeedSetting extends FeedSetting {
    readonly authentication: AuthMethod;
    readonly username: string | undefined;
    readonly tenant: string | undefined;
    readonly provider: string | undefined;
}

export const VersionFormat = {
    selected: 'selected',
    majorMinor: 'majorMinor',
} as const;
export type VersionFormat = typeof VersionFormat[keyof typeof VersionFormat];

export const RestoreOnOpen = {
    prompt: 'prompt',
    auto: 'auto',
    off: 'off',
} as const;
export type RestoreOnOpen = typeof RestoreOnOpen[keyof typeof RestoreOnOpen];

export interface AlpmSettings {
    readonly publicFeeds: readonly FeedSetting[];
    readonly privateFeeds: readonly PrivateFeedSetting[];
    readonly useAlNugetFeeds: boolean;
    readonly useAlGoFeeds: boolean;
    readonly searchDepth: number;
    readonly exclude: readonly string[];
    readonly appJsonCodeLens: boolean;
    readonly countryRegion: string;
    readonly dependencyVersion: DependencyVersionSetting;
    readonly includeDependencies: boolean;
    readonly replaceOtherVersions: boolean;
    readonly preferSource: boolean;
    readonly versionFormat: VersionFormat;
    readonly saveAppJson: boolean;
    readonly restoreOnOpen: RestoreOnOpen;
    readonly includePrerelease: boolean;
    readonly appSourceLookup: boolean;
    readonly lockFile: boolean;
    readonly catalogMaxAgeHours: number;
    readonly cacheMaxSizeMB: number;
    readonly maxConcurrentDownloads: number;
    readonly openEditorOnShow: boolean;
    readonly credentialProviderPath: string;
}

export const DEFAULT_PUBLIC_FEEDS: readonly Omit<FeedSetting, 'fromWorkspace' | 'patterns'>[] = [
    {
        name: 'Microsoft Symbols',
        url: 'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging/MSSymbols/nuget/v3/index.json',
        enabled: true,
        browse: true,
        restore: true,
    },
    {
        name: 'AppSource Symbols',
        url: 'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging/AppSourceSymbols/nuget/v3/index.json',
        enabled: true,
        browse: true,
        restore: true,
    },
    {
        name: 'Microsoft Apps',
        url: 'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging/MSApps/nuget/v3/index.json',
        enabled: true,
        browse: false,
        restore: true,
    },
];

export function readSettings(scope?: vscode.ConfigurationScope): AlpmSettings {
    const configuration = vscode.workspace.getConfiguration(SETTINGS_SECTION, scope);
    const publicFromWorkspace = definedInWorkspace(configuration, 'feeds.public');
    const privateFromWorkspace = definedInWorkspace(configuration, 'feeds.private');
    return {
        publicFeeds: readFeeds(configuration.get('feeds.public'), publicFromWorkspace),
        privateFeeds: readPrivateFeeds(configuration.get('feeds.private'), privateFromWorkspace),
        useAlNugetFeeds: readBoolean(configuration, 'feeds.useAlNugetFeeds', true),
        useAlGoFeeds: readBoolean(configuration, 'feeds.useAlGoFeeds', true),
        searchDepth: readInteger(configuration, 'appJson.searchDepth', 2, 0, 10),
        exclude: readStrings(configuration.get('appJson.exclude'), ['.git', 'node_modules', '.alpackages', '.snapshots', '.vscode']),
        appJsonCodeLens: readBoolean(configuration, 'appJson.codeLens', true),
        countryRegion: readString(configuration, 'countryRegion', ''),
        dependencyVersion: readEnum(configuration, 'dependencyVersion', DependencyVersionSetting, DependencyVersionSetting.followAl),
        includeDependencies: readBoolean(configuration, 'download.includeDependencies', true),
        replaceOtherVersions: readBoolean(configuration, 'download.replaceOtherVersions', true),
        preferSource: readBoolean(configuration, 'download.preferSource', true),
        versionFormat: readEnum(configuration, 'install.versionFormat', VersionFormat, VersionFormat.selected),
        saveAppJson: readBoolean(configuration, 'install.saveAppJson', true),
        restoreOnOpen: readEnum(configuration, 'restore.onOpen', RestoreOnOpen, RestoreOnOpen.prompt),
        includePrerelease: readBoolean(configuration, 'includePrerelease', false),
        appSourceLookup: readBoolean(configuration, 'appSource.lookup', true),
        lockFile: readBoolean(configuration, 'restore.lockFile', false),
        catalogMaxAgeHours: readNumber(configuration, 'catalog.maxAgeHours', 24, 1),
        cacheMaxSizeMB: readNumber(configuration, 'cache.maxSizeMB', 4096, 256),
        maxConcurrentDownloads: readInteger(configuration, 'http.maxConcurrentDownloads', 4, 1, 16),
        openEditorOnShow: readBoolean(configuration, 'sidebar.openEditorOnShow', false),
        credentialProviderPath: readString(configuration, 'auth.credentialProviderPath', ''),
    };
}

export function affectsSettings(event: vscode.ConfigurationChangeEvent): boolean {
    return event.affectsConfiguration(SETTINGS_SECTION);
}

function definedInWorkspace(configuration: vscode.WorkspaceConfiguration, key: string): boolean {
    const inspected = configuration.inspect(key);
    return inspected?.workspaceValue !== undefined || inspected?.workspaceFolderValue !== undefined;
}

function readFeeds(value: unknown, fromWorkspace: boolean): FeedSetting[] {
    return asArray(value).flatMap((entry) => {
        const feed = toFeed(asRecord(entry), fromWorkspace);
        return feed ? [feed] : [];
    });
}

function readPrivateFeeds(value: unknown, fromWorkspace: boolean): PrivateFeedSetting[] {
    return asArray(value).flatMap((entry) => {
        const record = asRecord(entry);
        const feed = toFeed(record, fromWorkspace);
        const authentication = record?.authentication;
        if (!feed || !isAuthMethod(authentication)) {
            return [];
        }
        return [{
            ...feed,
            authentication,
            username: optionalString(record?.username),
            tenant: optionalString(record?.tenant),
            provider: optionalString(record?.provider),
        }];
    });
}

function toFeed(record: Record<string, unknown> | undefined, fromWorkspace: boolean): FeedSetting | undefined {
    const url = typeof record?.url === 'string' ? record.url.trim() : '';
    if (!record || !url) {
        return undefined;
    }
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    return {
        name: name || url,
        url,
        enabled: record.enabled !== false,
        browse: record.browse !== false,
        restore: record.restore !== false,
        fromWorkspace,
        patterns: readStrings(record.patterns, []).map(pattern => pattern.trim()),
    };
}

function isAuthMethod(value: unknown): value is AuthMethod {
    return typeof value === 'string' && (Object.values(AuthMethod) as string[]).includes(value);
}

function readBoolean(configuration: vscode.WorkspaceConfiguration, key: string, fallback: boolean): boolean {
    const value: unknown = configuration.get(key);
    return typeof value === 'boolean' ? value : fallback;
}

function readString(configuration: vscode.WorkspaceConfiguration, key: string, fallback: string): string {
    const value: unknown = configuration.get(key);
    return typeof value === 'string' ? value.trim() : fallback;
}

function readNumber(configuration: vscode.WorkspaceConfiguration, key: string, fallback: number, minimum: number): number {
    const value: unknown = configuration.get(key);
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(minimum, value) : fallback;
}

function readInteger(configuration: vscode.WorkspaceConfiguration, key: string, fallback: number, minimum: number, maximum: number): number {
    const value: unknown = configuration.get(key);
    return typeof value === 'number' && Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, Math.floor(value))) : fallback;
}

function readEnum<T extends string>(configuration: vscode.WorkspaceConfiguration, key: string, allowed: Readonly<Record<string, T>>, fallback: T): T {
    const value: unknown = configuration.get(key);
    return typeof value === 'string' && (Object.values(allowed) as string[]).includes(value) ? value as T : fallback;
}

function readStrings(value: unknown, fallback: readonly string[]): string[] {
    return Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string' && each.trim() !== '') : [...fallback];
}

function optionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function asArray(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
