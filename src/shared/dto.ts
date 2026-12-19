export const Tab = {
    browse: 'browse',
    installed: 'installed',
    missing: 'missing',
    updates: 'updates',
    consolidate: 'consolidate',
} as const;
export type Tab = typeof Tab[keyof typeof Tab];

export const Layout = {
    wide: 'wide',
    compact: 'compact',
} as const;
export type Layout = typeof Layout[keyof typeof Layout];

export const SourceStatus = {
    idle: 'idle',
    loading: 'loading',
    ready: 'ready',
    error: 'error',
    signInRequired: 'signInRequired',
} as const;
export type SourceStatus = typeof SourceStatus[keyof typeof SourceStatus];

export interface SourceDto {
    readonly id: string;
    readonly name: string;
    readonly url: string;
    readonly kind: 'public' | 'private' | 'al' | 'alGo';
    readonly authentication: string | undefined;
    readonly browse: boolean;
    readonly restore: boolean;
    readonly status: SourceStatus;
    readonly packageCount: number | undefined;
    readonly fetchedAt: number | undefined;
    readonly message: string | undefined;
}

export interface AppDto {
    readonly key: string;
    readonly id: string;
    readonly name: string;
    readonly publisher: string;
    readonly version: string;
    readonly folder: string;
    readonly application: string | undefined;
    readonly platform: string | undefined;
    readonly cacheFolders: readonly string[];
    readonly country: string;
    readonly missingCount: number;
    readonly error: string | undefined;
}

export interface OptionsDto {
    readonly includeDependencies: boolean;
    readonly preferSource: boolean;
    readonly dependencyVersion: string;
    readonly replaceOtherVersions: boolean;
}

export interface HostStateDto {
    readonly sources: readonly SourceDto[];
    readonly sourceSettings: readonly SourceSettingDto[];
    readonly apps: readonly AppDto[];
    readonly targetAppKey: string;
    readonly activeAppKey: string | undefined;
    readonly counts: { readonly installed: number; readonly missing: number; readonly updates: number; readonly consolidate: number };
    readonly countries: readonly string[];
    readonly country: string;
    readonly includePrerelease: boolean;
    readonly options: OptionsDto;
    readonly scanning: boolean;
    readonly checkingUpdates: boolean;
}

export interface PackageRowDto {
    readonly key: string;
    readonly appId: string | undefined;
    readonly packageId: string;
    readonly title: string;
    readonly publisher: string;
    readonly description: string;
    readonly latestVersion: string;
    readonly country: string | undefined;
    readonly kind: string;
    readonly sources: readonly string[];
    readonly installedVersion: string | undefined;
    readonly referencedVersion: string | undefined;
    readonly updateAvailable: boolean;
    readonly iconUrl: string | undefined;
}

export interface SearchRequestDto {
    readonly text: string;
    readonly sourceId: string;
    readonly publishers: readonly string[];
    readonly country: string;
    readonly kind: string;
    readonly hideTests: boolean;
    readonly hideInstalled: boolean;
    readonly sort: string;
    readonly skip: number;
    readonly take: number;
}

export interface PublisherFacetDto {
    readonly name: string;
    readonly count: number;
}

export interface SearchResultDto {
    readonly requestId: number;
    readonly total: number;
    readonly skip: number;
    readonly rows: readonly PackageRowDto[];
    readonly publishers: readonly PublisherFacetDto[];
    readonly partial: boolean;
}

export interface VersionDto {
    readonly version: string;
    readonly text: string;
    readonly sources: readonly string[];
    readonly tags: readonly string[];
    readonly requires: string | undefined;
}

export interface TargetDto {
    readonly apps: readonly string[];
    readonly businessCentral: string;
}

export interface VariantDto {
    readonly packageId: string;
    readonly country: string | undefined;
    readonly kind: string;
    readonly sources: readonly string[];
}

export interface DependencyDto {
    readonly packageId: string;
    readonly key: string | undefined;
    readonly name: string;
    readonly range: string;
}

export interface ManifestDto {
    readonly name: string;
    readonly publisher: string;
    readonly version: string;
    readonly brief: string;
    readonly description: string;
    readonly runtime: string;
    readonly target: string;
    readonly platform: string;
    readonly application: string;
    readonly links: readonly { readonly label: string; readonly url: string }[];
    readonly idRanges: readonly string[];
    readonly dependencies: readonly string[];
    readonly internalsVisibleTo: readonly string[];
    readonly hasSource: boolean;
    readonly builtBy: string;
    readonly buildTimestamp: string;
    readonly compilerVersion: string;
    readonly logo: string | undefined;
}

export interface InstalledReferenceDto {
    readonly version: string;
    readonly cacheFolder: string;
    readonly fileName: string;
    readonly fileKey: string;
    readonly hasSource: boolean;
}

export interface AppReferenceDto {
    readonly appKey: string;
    readonly appName: string;
    readonly version: string;
}

export interface DetailsDto {
    readonly key: string;
    readonly title: string;
    readonly publisher: string;
    readonly description: string;
    readonly appId: string | undefined;
    readonly packageId: string;
    readonly variants: readonly VariantDto[];
    readonly versions: readonly VersionDto[] | undefined;
    readonly selectedVersion: string | undefined;
    readonly target: TargetDto | undefined;
    readonly dependencies: readonly DependencyDto[] | undefined;
    readonly published: string | undefined;
    readonly installed: readonly InstalledReferenceDto[];
    readonly references: readonly AppReferenceDto[];
    readonly manifest: ManifestDto | undefined;
    readonly manifestState: 'none' | 'loading' | 'loaded' | 'unavailable';
    readonly fullAppPackageId: string | undefined;
    readonly sources: readonly string[];
    readonly error: string | undefined;
}

export interface InstalledRowDto {
    readonly key: string;
    readonly packageKey: string;
    readonly appId: string;
    readonly name: string;
    readonly publisher: string;
    readonly version: string;
    readonly fileName: string;
    readonly cacheFolder: string;
    readonly size: number;
    readonly hasSource: boolean;
    readonly format: string;
    readonly source: string | undefined;
    readonly requiredBy: readonly string[];
    readonly duplicate: boolean;
    readonly unused: boolean;
    readonly updateVersion: string | undefined;
}

export interface MissingRowDto {
    readonly key: string;
    readonly appId: string;
    readonly name: string;
    readonly publisher: string;
    readonly minVersion: string;
    readonly requiredBy: readonly string[];
    readonly apps: readonly string[];
    readonly installedVersion: string | undefined;
}

export interface UpdateRowDto {
    readonly key: string;
    readonly packageKey: string;
    readonly appId: string;
    readonly name: string;
    readonly publisher: string;
    readonly currentVersion: string;
    readonly availableVersion: string;
    readonly packageId: string;
    readonly versionText: string;
    readonly referenced: boolean;
}

export const OperationState = {
    running: 'running',
    done: 'done',
    failed: 'failed',
    cancelled: 'cancelled',
} as const;
export type OperationState = typeof OperationState[keyof typeof OperationState];

export interface OperationDto {
    readonly id: string;
    readonly title: string;
    readonly message: string;
    readonly percent: number | undefined;
    readonly state: OperationState;
}

export interface IconDto {
    readonly url: string;
    readonly tile: boolean;
}

export interface IconRequestDto {
    readonly appId: string;
    readonly publisher: string;
}

export interface ListingDto {
    readonly url: string;
    readonly version: string | undefined;
    readonly helpUrl: string | undefined;
    readonly supportUrl: string | undefined;
}

export const SourceList = {
    public: 'public',
    private: 'private',
} as const;
export type SourceList = typeof SourceList[keyof typeof SourceList];

export const SourceChange = {
    toggle: 'toggle',
    up: 'up',
    down: 'down',
    remove: 'remove',
} as const;
export type SourceChange = typeof SourceChange[keyof typeof SourceChange];

export interface SourceSettingDto {
    readonly list: SourceList;
    readonly index: number;
    readonly name: string;
    readonly url: string;
    readonly enabled: boolean;
    readonly authentication: string | undefined;
    readonly patterns: readonly string[];
    readonly inWorkspace: boolean;
    readonly sourceId: string | undefined;
}

export const SourceTestState = {
    testing: 'testing',
    ok: 'ok',
    signInRequired: 'signInRequired',
    forbidden: 'forbidden',
    failed: 'failed',
} as const;
export type SourceTestState = typeof SourceTestState[keyof typeof SourceTestState];

export interface SourceTestDto {
    readonly sourceId: string;
    readonly state: SourceTestState;
    readonly message: string;
}

export interface ConsolidateRowDto {
    readonly key: string;
    readonly kind: 'application' | 'platform' | 'dependency';
    readonly appId: string | undefined;
    readonly name: string;
    readonly publisher: string;
    readonly references: readonly { readonly appKey: string; readonly appName: string; readonly version: string }[];
    readonly versions: readonly string[];
}
