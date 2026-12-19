import type { DetailsDto, HostStateDto, PackageRowDto } from '@shared/dto';

export const HOST_STATE: HostStateDto = {
    sources: [
        { id: 'as', name: 'AppSource Symbols', url: '', kind: 'public', authentication: undefined, browse: true, restore: true, status: 'loading', packageCount: 2000, fetchedAt: undefined, message: undefined },
    ],
    sourceSettings: [
        { list: 'public', index: 0, name: 'AppSource Symbols', url: 'https://feed.example/appsource', enabled: true, authentication: undefined, patterns: [], inWorkspace: false, sourceId: 'as' },
        { list: 'public', index: 1, name: 'Old feed', url: 'https://feed.example/old', enabled: false, authentication: undefined, patterns: [], inWorkspace: false, sourceId: undefined },
    ],
    apps: [
        { key: 'sales', id: 'id', name: 'Sales', publisher: 'Contoso', version: '1.0.0.0', folder: 'sales', application: '29.0.0.0', platform: '29.0.0.0', cacheFolders: [], country: 'DE', missingCount: 1, error: undefined },
    ],
    targetAppKey: '',
    activeAppKey: 'sales',
    counts: { installed: 0, missing: 1, updates: 0, consolidate: 0 },
    countries: ['W1', 'DE'],
    country: 'DE',
    includePrerelease: false,
    options: { includeDependencies: true, preferSource: true, dependencyVersion: 'followAl', replaceOtherVersions: true },
    scanning: false,
    checkingUpdates: false,
};

export function packageRow(key: string): PackageRowDto {
    return {
        key,
        appId: key,
        packageId: `Package.${key}`,
        title: `Package ${key}`,
        publisher: 'Publisher',
        description: 'Description',
        latestVersion: '1.0.0.0',
        country: undefined,
        kind: 'symbols',
        sources: ['AppSource Symbols'],
        installedVersion: undefined,
        referencedVersion: undefined,
        updateAvailable: false,
        iconUrl: undefined,
    };
}

export function details(key: string): DetailsDto {
    return {
        key,
        title: 'Continia Core',
        publisher: 'Continia Software',
        description: 'Shared functionality',
        appId: '4b915d7e-c02a-435f-85ab-649086c1e002',
        packageId: 'ContiniaSoftware.ContiniaCore.symbols.4b915d7e-c02a-435f-85ab-649086c1e002',
        variants: [],
        versions: [
            { version: '29.2.0.290884', text: '29.2.0.290884', sources: ['AppSource Symbols'], tags: ['latest'], requires: undefined },
            { version: '27.4.0.442535', text: '27.4.0.442535', sources: ['AppSource Symbols'], tags: [], requires: undefined },
        ],
        selectedVersion: '29.2.0.290884',
        target: undefined,
        dependencies: [],
        published: undefined,
        installed: [],
        references: [],
        manifest: undefined,
        manifestState: 'none',
        fullAppPackageId: undefined,
        sources: ['AppSource Symbols'],
        error: undefined,
    };
}
