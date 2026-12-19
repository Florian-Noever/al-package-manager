import { OperationState } from '@shared/dto';
import { ExtensionMessageType } from '@shared/messages';

import type { ConsolidateRowDto, DetailsDto, HostStateDto, IconDto, IconRequestDto, InstalledRowDto, MissingRowDto, PackageRowDto, UpdateRowDto } from '@shared/dto';
import type { ExtensionMessage } from '@shared/messages';

const BASE = '437dbf0e-84ff-417a-965d-ed2bb9650972';
const SYSTEM_APP = '63ca2fa4-4f03-4f2b-a480-172fef340d3f';
const CORE = '4b915d7e-c02a-435f-85ab-649086c1e002';
const CONTINIA_ICON = 'https://catalogartifact.azureedge.net/publicartifacts/continia365.continia-banking-usa-458ab19b-0ed1-4ce8-8e75-55dd263619fa/image2_Continia.png';
const MICROSOFT_TILE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#5f5f5f" stroke-width="1.4" stroke-linejoin="round"><path d="M12 3 3 7.5 12 12l9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/></svg>')}`;

const PACKAGES: PackageRowDto[] = [
    row(BASE, `Microsoft.BaseApplication.DE.symbols.${BASE}`, 'Base Application', 'Microsoft', 'Business logic for sales, purchasing, inventory, finance and more.', '29.2.59433.59953', 'DE', 'Microsoft Symbols', '29.0.53280.56270'),
    row(SYSTEM_APP, `Microsoft.SystemApplication.DE.symbols.${SYSTEM_APP}`, 'System Application', 'Microsoft', 'Modules that provide functionality for all Business Central apps.', '29.2.59433.59953', 'DE', 'Microsoft Symbols', '29.2.59433.59953'),
    row('c1335042-3002-4257-bf8a-75c898ccb1b8', 'Microsoft.Application.DE.symbols', 'Application', 'Microsoft', 'Provides business processes that are typical for small and mid-sized companies.', '29.2.59433.59953', 'DE', 'Microsoft Symbols'),
    row(CORE, `ContiniaSoftware.ContiniaCore.symbols.${CORE}`, 'Continia Core', 'Continia Software', 'This app is installed automatically and contains important functionality shared by all apps from Continia Software.', '29.2.0.290884', undefined, 'AppSource Symbols', '27.4.0.442535'),
    row('83461f48-dd16-49ea-b00c-e656830c640f', 'ContiniaSoftware.ContiniaBanking.symbols.83461f48-dd16-49ea-b00c-e656830c640f', 'Continia Banking', 'Continia Software', 'Payments, bank reconciliation and statement import for Business Central.', '29.2.1.286565', undefined, 'AppSource Symbols', undefined, '29.0.0.0'),
    row('009dc3e3-3080-4e48-92fc-1bc7a0ef4caa', 'ContiniaSoftware.ContiniaBankingDE.symbols.009dc3e3-3080-4e48-92fc-1bc7a0ef4caa', 'Continia Banking (DE)', 'Continia Software', 'German localization of Continia Banking.', '29.2.1.286565', undefined, 'AppSource Symbols'),
    row('c14edd30-654a-4d8d-8eed-c68079dc44f2', 'ARQUICONSULTSA.ARQEBIIntegrationwithContinia.symbols.c14edd30-654a-4d8d-8eed-c68079dc44f2', 'ARQEBI Integration with Continia', 'ARQUICONSULT SA', 'ARQEBI Integration with Continia', '1.0.42008', undefined, 'AppSource Symbols'),
    row('58623bfa-0559-4bc2-ae1c-0979c29fd9e0', 'Microsoft.IntelligentCloudBase.DE.symbols.58623bfa-0559-4bc2-ae1c-0979c29fd9e0', 'Intelligent Cloud Base', 'Microsoft', 'Configure your Cloud Migration environment and replicate on-premises data to your cloud tenant.', '29.2.59433.59953', 'DE', 'Microsoft Symbols'),
    row('77207c9d-baaa-491c-8d22-6e27568dd038', 'AxiansHealthcare.ZorgERP-Continia.symbols.77207c9d-baaa-491c-8d22-6e27568dd038', 'Zorg ERP - Continia', 'Axians Healthcare', 'Zorg ERP - Continia', '26.12.1', undefined, 'AppSource Symbols'),
];

const STATE: HostStateDto = {
    sources: [
        { id: 'ms', name: 'Microsoft Symbols', url: '', kind: 'public', authentication: undefined, browse: true, restore: true, status: 'ready', packageCount: 5036, fetchedAt: Date.now() - 3_600_000, message: undefined },
        { id: 'as', name: 'AppSource Symbols', url: '', kind: 'public', authentication: undefined, browse: true, restore: true, status: 'loading', packageCount: 9750, fetchedAt: undefined, message: undefined },
        { id: 'apps', name: 'Microsoft Apps', url: '', kind: 'public', authentication: undefined, browse: false, restore: true, status: 'idle', packageCount: undefined, fetchedAt: undefined, message: undefined },
        { id: 'contoso', name: 'Contoso Apps', url: '', kind: 'private', authentication: 'microsoft', browse: true, restore: true, status: 'signInRequired', packageCount: undefined, fetchedAt: undefined, message: 'requires authentication' },
    ],
    sourceSettings: [
        { list: 'private', index: 0, name: 'Contoso Apps', url: 'https://pkgs.dev.azure.com/contoso/_packaging/bc-apps/nuget/v3/index.json', enabled: true, authentication: 'microsoft', patterns: ['Contoso.*'], inWorkspace: false, sourceId: 'contoso' },
        { list: 'public', index: 0, name: 'Microsoft Symbols', url: 'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging/MSSymbols/nuget/v3/index.json', enabled: true, authentication: undefined, patterns: [], inWorkspace: false, sourceId: 'ms' },
        { list: 'public', index: 1, name: 'AppSource Symbols', url: 'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging/AppSourceSymbols/nuget/v3/index.json', enabled: true, authentication: undefined, patterns: [], inWorkspace: false, sourceId: 'as' },
        { list: 'public', index: 2, name: 'Microsoft Apps', url: 'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging/MSApps/nuget/v3/index.json', enabled: true, authentication: undefined, patterns: [], inWorkspace: false, sourceId: 'apps' },
        { list: 'public', index: 3, name: 'Old feed', url: 'https://nuget.example.com/v3/index.json', enabled: false, authentication: undefined, patterns: [], inWorkspace: true, sourceId: undefined },
    ],
    apps: [
        { key: 'sales', id: '11111111-2222-3333-4444-555555555555', name: 'Sales Extension', publisher: 'Contoso', version: '1.4.0.0', folder: 'sales-ext', application: '29.0.0.0', platform: '29.0.0.0', cacheFolders: ['/ws/sales-ext/.alpackages'], country: 'DE', missingCount: 2, error: undefined },
        { key: 'tests', id: '11111111-2222-3333-4444-666666666666', name: 'Sales Extension Tests', publisher: 'Contoso', version: '1.4.0.0', folder: 'sales-ext-test', application: '29.0.0.0', platform: '29.0.0.0', cacheFolders: ['/ws/sales-ext-test/.alpackages'], country: 'DE', missingCount: 0, error: undefined },
    ],
    targetAppKey: '',
    activeAppKey: 'sales',
    counts: { installed: 6, missing: 2, updates: 2, consolidate: 2 },
    countries: ['W1', 'AT', 'CH', 'DE', 'DK', 'GB', 'NL', 'US'],
    country: 'DE',
    includePrerelease: false,
    options: { includeDependencies: true, preferSource: true, dependencyVersion: 'followAl', replaceOtherVersions: true },
    scanning: false,
    checkingUpdates: false,
};

const INSTALLED: InstalledRowDto[] = [
    installed(BASE, 'Base Application', 'Microsoft', '29.0.53280.56270', 112_000_000, true, '29.2.59433.59953'),
    installed(SYSTEM_APP, 'System Application', 'Microsoft', '29.2.59433.59953', 22_000_000, true),
    installed('c1335042-3002-4257-bf8a-75c898ccb1b8', 'Application', 'Microsoft', '29.2.59433.59953', 9_000, true),
    installed('8874ed3a-0643-4247-9ced-7a7002f7135d', 'System', 'Microsoft', '29.0.59842.0', 661_000, false),
    installed(CORE, 'Continia Core', 'Continia Software', '27.4.0.442535', 140_000, false, '27.6.0.552663'),
    { ...installed(CORE, 'Continia Core', 'Continia Software', '27.0.0.1', 139_000, false), key: 'file:///old-core', duplicate: true },
];

const MISSING: MissingRowDto[] = [
    { key: '83461f48-dd16-49ea-b00c-e656830c640f', appId: '83461f48-dd16-49ea-b00c-e656830c640f', name: 'Continia Banking', publisher: 'Continia Software', minVersion: '29.0.0.0', requiredBy: ['Sales Extension'], apps: ['Sales Extension'], installedVersion: undefined },
    { key: 'f3552374-a1f2-4356-848e-196002525837', appId: 'f3552374-a1f2-4356-848e-196002525837', name: 'Business Foundation', publisher: 'Microsoft', minVersion: '29.2.0.0', requiredBy: ['via Application 29.2.59433.59953'], apps: ['Sales Extension'], installedVersion: undefined },
];

const UPDATES: UpdateRowDto[] = [
    { key: BASE, packageKey: BASE, appId: BASE, name: 'Base Application', publisher: 'Microsoft', currentVersion: '29.0.53280.56270', availableVersion: '29.2.59433.59953', packageId: `Microsoft.BaseApplication.DE.symbols.${BASE}`, versionText: '29.2.59433.59953', referenced: false },
    { key: CORE, packageKey: CORE, appId: CORE, name: 'Continia Core', publisher: 'Continia Software', currentVersion: '27.4.0.442535', availableVersion: '27.6.0.552663', packageId: `ContiniaSoftware.ContiniaCore.symbols.${CORE}`, versionText: '27.6.0.552663', referenced: true },
];

const CONSOLIDATE: ConsolidateRowDto[] = [
    {
        key: 'application',
        kind: 'application',
        appId: 'c1335042-3002-4257-bf8a-75c898ccb1b8',
        name: 'Application',
        publisher: 'Microsoft',
        references: [{ appKey: 'sales', appName: 'Sales Extension', version: '29.0.0.0' }, { appKey: 'tests', appName: 'Sales Extension Tests', version: '28.0.0.0' }],
        versions: ['29.0.0.0', '28.0.0.0'],
    },
    {
        key: CORE,
        kind: 'dependency',
        appId: CORE,
        name: 'Continia Core',
        publisher: 'Continia Software',
        references: [{ appKey: 'sales', appName: 'Sales Extension', version: '27.0.0.0' }, { appKey: 'tests', appName: 'Sales Extension Tests', version: '27.4.0.442535' }],
        versions: ['27.4.0.442535', '27.0.0.0'],
    },
];

export function installDevHost(): void {
    let state: unknown;
    (globalThis as Record<string, unknown>).acquireVsCodeApi = () => ({
        postMessage: (message: { type: string } & Record<string, unknown>) => {
            setTimeout(() => respond(message), 60);
        },
        getState: () => state,
        setState: (value: unknown) => {
            state = value;
        },
    });
}

function post(message: ExtensionMessage): void {
    window.dispatchEvent(new MessageEvent('message', { data: message }));
}

function respond(message: { type: string } & Record<string, unknown>): void {
    switch (message.type) {
        case 'ready':
            post({ type: ExtensionMessageType.state, payload: STATE });
            post({ type: ExtensionMessageType.installed, payload: { rows: INSTALLED } });
            post({ type: ExtensionMessageType.missing, payload: { rows: MISSING } });
            post({ type: ExtensionMessageType.updates, payload: { rows: UPDATES, checked: true } });
            post({ type: ExtensionMessageType.consolidate, payload: { rows: CONSOLIDATE } });
            break;
        case 'search': {
            const request = message.request as { text: string; skip: number };
            const text = request.text.toLowerCase();
            const rows = PACKAGES.filter(each => !text || `${each.title} ${each.publisher} ${each.packageId}`.toLowerCase().includes(text));
            post({
                type: ExtensionMessageType.searchResults,
                payload: {
                    requestId: message.requestId as number,
                    total: rows.length,
                    skip: request.skip,
                    rows: request.skip === 0 ? rows : [],
                    publishers: [{ name: 'Microsoft', count: 4 }, { name: 'Continia Software', count: 3 }, { name: 'ARQUICONSULT SA', count: 1 }],
                    partial: true,
                },
            });
            break;
        }
        case 'select': {
            const selected = details(message.key as string, message.version as string | undefined);
            post({ type: ExtensionMessageType.details, payload: selected });
            if (selected.appId && selected.publisher === 'Continia Software') {
                post({ type: ExtensionMessageType.listing, payload: { appId: selected.appId, listing: { url: 'https://appsource.microsoft.com/en-us/product/dynamics-365-business-central/', version: '29.2.1.286565', helpUrl: 'https://docs.continia.com/', supportUrl: undefined } } });
            }
            break;
        }
        case 'icons':
            post({
                type: ExtensionMessageType.icons,
                payload: { icons: Object.fromEntries((message.apps as IconRequestDto[]).map(app => [app.appId, devIcon(app.publisher)])) },
            });
            break;
        case 'install':
        case 'download':
            simulateOperation(message.type === 'install' ? 'Installing Continia Core' : 'Downloading Continia Core');
            break;
        default:
            break;
    }
}

function devIcon(publisher: string): IconDto | null {
    if (publisher === 'Continia Software') {
        return { url: CONTINIA_ICON, tile: false };
    }
    return publisher === 'Microsoft' ? { url: MICROSOFT_TILE, tile: true } : null;
}

function details(key: string, version: string | undefined): DetailsDto {
    const package_ = PACKAGES.find(each => each.key === key) ?? PACKAGES[3];
    const versions = ['29.2.0.290884', '29.2.0.285437', '29.1.0.244450', '29.0.0.221304', '28.8.0.470883', '28.7.0.423879', '27.6.0.552663', '27.4.0.442535', '27.0.0.1'];
    const selected = version ?? versions[0];
    const isCore = package_.key === CORE;
    return {
        key: package_.key,
        title: package_.title,
        publisher: package_.publisher,
        description: package_.description,
        appId: package_.appId,
        packageId: package_.packageId,
        variants: [{ packageId: package_.packageId, country: package_.country, kind: 'symbols', sources: [...package_.sources] }],
        versions: versions.map((text, index) => ({
            version: text,
            text,
            sources: ['AppSource Symbols'],
            tags: [...(index === 0 ? ['latest'] : []), ...(text === '27.4.0.442535' ? ['installed'] : []), ...(text === '27.0.0.1' ? ['in app.json'] : [])],
            requires: undefined,
        })),
        selectedVersion: selected,
        target: { apps: ['Sales Extension'], businessCentral: '29' },
        dependencies: [
            { packageId: 'Microsoft.Application.symbols', key: 'c1335042-3002-4257-bf8a-75c898ccb1b8', name: 'Application', range: '≥ 29.0.0.0' },
            { packageId: 'Microsoft.Platform.symbols', key: '8874ed3a-0643-4247-9ced-7a7002f7135d', name: 'Platform', range: '≥ 29.0.0.0' },
            { packageId: 'Microsoft.IntelligentCloudBase.symbols.58623bfa-0559-4bc2-ae1c-0979c29fd9e0', key: '58623bfa-0559-4bc2-ae1c-0979c29fd9e0', name: 'IntelligentCloudBase', range: '≥ 29.0.0.0' },
        ],
        published: undefined,
        installed: isCore ? [{ version: '27.4.0.442535', cacheFolder: 'sales-ext/.alpackages', fileName: 'Continia Software_Continia Core_27.4.0.442535.app', fileKey: 'file:///core', hasSource: false }] : [],
        references: isCore ? [{ appKey: 'sales', appName: 'Sales Extension', version: '27.0.0.0' }] : [],
        manifest: isCore ? {
            name: 'Continia Core',
            publisher: 'Continia Software',
            version: selected ?? '',
            brief: 'Shared functionality for all Continia apps.',
            description: package_.description,
            runtime: '16.0',
            target: 'Cloud',
            platform: '29.0.0.0',
            application: '29.0.0.0',
            links: [
                { label: 'Help', url: 'https://docs.continia.com/en-us/' },
                { label: 'Website', url: 'http://www.continia.com/' },
                { label: 'EULA', url: 'https://www.continia.com/global/legal/trust-center/' },
                { label: 'Privacy', url: 'https://www.continia.com/global/legal/trust-center/' },
            ],
            idRanges: ['6192771–6192870', '6225381–6225480'],
            dependencies: ['Intelligent Cloud Base (Microsoft) ≥ 29.0.0.0'],
            internalsVisibleTo: ['Continia Core Test Suite', 'Continia Core Utility'],
            hasSource: false,
            builtBy: 'BcContainerHelper,6.1.2',
            buildTimestamp: '2026-11-03T13:23:14Z',
            compilerVersion: '16.0.21.53261',
            logo: undefined,
        } : undefined,
        manifestState: isCore ? 'loaded' : 'none',
        fullAppPackageId: package_.publisher === 'Microsoft' ? package_.packageId.replace('.symbols', '') : undefined,
        sources: [...package_.sources],
        error: undefined,
    };
}

function simulateOperation(title: string): void {
    const id = `dev-${Date.now()}`;
    let percent = 0;
    const timer = setInterval(() => {
        percent += 20;
        const done = percent >= 100;
        post({
            type: ExtensionMessageType.operation,
            payload: { id, title, message: done ? '' : `${percent / 20}/5 Continia Core 29.2.0.290884`, percent, state: done ? OperationState.done : OperationState.running },
        });
        if (done) {
            clearInterval(timer);
        }
    }, 500);
}

function row(appId: string, packageId: string, title: string, publisher: string, description: string, latestVersion: string, country: string | undefined, source: string, installedVersion?: string, referencedVersion?: string): PackageRowDto {
    return {
        key: appId,
        appId,
        packageId,
        title,
        publisher,
        description,
        latestVersion,
        country,
        kind: 'symbols',
        sources: [source],
        installedVersion,
        referencedVersion,
        updateAvailable: installedVersion !== undefined && installedVersion !== latestVersion,
        iconUrl: undefined,
    };
}

function installed(appId: string, name: string, publisher: string, version: string, size: number, hasSource: boolean, updateVersion?: string): InstalledRowDto {
    return {
        key: `file:///${name}_${version}`,
        packageKey: appId,
        appId,
        name,
        publisher,
        version,
        fileName: `${publisher}_${name}_${version}.app`,
        cacheFolder: '',
        size,
        hasSource,
        format: 'app',
        source: publisher === 'Microsoft' ? 'Microsoft Apps' : 'AppSource Symbols',
        requiredBy: ['Sales Extension'],
        duplicate: false,
        unused: false,
        updateVersion,
    };
}
