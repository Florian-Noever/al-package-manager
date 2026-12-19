import * as http from 'node:http';

import { buildAppFile, buildNupkg } from '../support/builders';

import type { AppSpec } from '../support/builders';

export const IDS = {
    application: 'c1335042-3002-4257-bf8a-75c898ccb1b8',
    baseApplication: '437dbf0e-84ff-417a-965d-ed2bb9650972',
    systemApplication: '63ca2fa4-4f03-4f2b-a480-172fef340d3f',
    platform: '8874ed3a-0643-4247-9ced-7a7002f7135d',
    library: 'aaaaaaaa-0000-0000-0000-000000000001',
    reports: 'bbbbbbbb-0000-0000-0000-000000000002',
} as const;

interface FeedPackage {
    readonly id: string;
    readonly version: string;
    readonly title: string;
    readonly publisher: string;
    readonly app: AppSpec;
    readonly dependencies: readonly { id: string; version: string }[];
}

function microsoftRelease(major: number): FeedPackage[] {
    const line = `[${major}.0.0.0,${major}.1.0.0)`;
    const version = `${major}.0.1.1`;
    return [
        {
            id: 'Microsoft.Application.symbols',
            version,
            title: 'Application',
            publisher: 'Microsoft',
            app: {
                id: IDS.application,
                name: 'Application',
                publisher: 'Microsoft',
                version,
                platform: `${major}.0.0.0`,
                dependencies: [
                    { id: IDS.baseApplication, name: 'Base Application', publisher: 'Microsoft', minVersion: version },
                    { id: IDS.systemApplication, name: 'System Application', publisher: 'Microsoft', minVersion: version },
                ],
            },
            dependencies: [
                { id: `Microsoft.BaseApplication.symbols.${IDS.baseApplication}`, version: line },
                { id: `Microsoft.SystemApplication.symbols.${IDS.systemApplication}`, version: line },
                { id: 'Microsoft.Platform.symbols', version: line },
            ],
        },
        {
            id: `Microsoft.BaseApplication.symbols.${IDS.baseApplication}`,
            version,
            title: 'Base Application',
            publisher: 'Microsoft',
            app: {
                id: IDS.baseApplication,
                name: 'Base Application',
                publisher: 'Microsoft',
                version,
                platform: `${major}.0.0.0`,
                dependencies: [{ id: IDS.systemApplication, name: 'System Application', publisher: 'Microsoft', minVersion: version }],
            },
            dependencies: [
                { id: `Microsoft.SystemApplication.symbols.${IDS.systemApplication}`, version: line },
                { id: 'Microsoft.Platform.symbols', version: line },
            ],
        },
        {
            id: `Microsoft.SystemApplication.symbols.${IDS.systemApplication}`,
            version,
            title: 'System Application',
            publisher: 'Microsoft',
            app: { id: IDS.systemApplication, name: 'System Application', publisher: 'Microsoft', version, platform: `${major}.0.0.0` },
            dependencies: [{ id: 'Microsoft.Platform.symbols', version: line }],
        },
        {
            id: 'Microsoft.Platform.symbols',
            version: `${major}.0.500`,
            title: 'Platform',
            publisher: 'Microsoft',
            app: { id: IDS.platform, name: 'System', publisher: 'Microsoft', version: `${major}.0.500.0` },
            dependencies: [],
        },
    ];
}

export const PACKAGES: readonly FeedPackage[] = [
    ...microsoftRelease(27),
    ...microsoftRelease(28),
    ...['1.0.0.0', '1.2.0.0'].map(version => ({
        id: `Contoso.ContosoLibrary.symbols.${IDS.library}`,
        version,
        title: 'Contoso Library',
        publisher: 'Contoso',
        app: { id: IDS.library, name: 'Contoso Library', publisher: 'Contoso', version, application: '27.0.0.0', platform: '27.0.0.0' },
        dependencies: [{ id: 'Microsoft.Application.symbols', version: '27.0.0' }],
    })),
    {
        id: `Contoso.ContosoReports.symbols.${IDS.reports}`,
        version: '2.0.0.0',
        title: 'Contoso Reports',
        publisher: 'Contoso',
        app: {
            id: IDS.reports,
            name: 'Contoso Reports',
            publisher: 'Contoso',
            version: '2.0.0.0',
            application: '27.0.0.0',
            platform: '27.0.0.0',
            dependencies: [{ id: IDS.library, name: 'Contoso Library', publisher: 'Contoso', minVersion: '1.0.0.0' }],
        },
        dependencies: [
            { id: `Contoso.ContosoLibrary.symbols.${IDS.library}`, version: '1.0.0.0' },
            { id: 'Microsoft.Application.symbols', version: '27.0.0' },
        ],
    },
];

export interface MockFeed {
    readonly url: string;
    readonly requests: string[];
    close(): Promise<void>;
}

export async function startMockFeed(): Promise<MockFeed> {
    const nupkgs = new Map(PACKAGES.map(each => [`${each.id.toLowerCase()}/${each.version}`, buildNupkg({
        id: each.id,
        version: each.version,
        title: each.title,
        authors: each.publisher,
        dependencies: each.dependencies,
        appFileName: `${each.app.publisher}_${each.app.name}_${each.app.version}.app`,
        app: buildAppFile(each.app),
    })]));
    const requests: string[] = [];
    const server = http.createServer((request, response) => {
        const url = new URL(request.url ?? '/', 'http://localhost');
        requests.push(url.pathname + url.search);
        const base = `http://${request.headers.host ?? 'localhost'}`;
        const json = (value: unknown): void => {
            response.writeHead(200, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify(value));
        };
        if (url.pathname === '/v3/index.json') {
            json({
                version: '3.0.0',
                resources: [
                    { '@id': `${base}/query`, '@type': 'SearchQueryService/3.5.0' },
                    { '@id': `${base}/flat/`, '@type': 'PackageBaseAddress/3.0.0' },
                ],
            });
            return;
        }
        if (url.pathname === '/query') {
            const query = (url.searchParams.get('q') ?? '').toLowerCase();
            const skip = Number(url.searchParams.get('skip') ?? 0);
            const take = Number(url.searchParams.get('take') ?? 20);
            const ids = [...new Set(PACKAGES.map(each => each.id))].filter(id => id.toLowerCase().includes(query));
            json({
                totalHits: 0,
                data: ids.slice(skip, skip + take).map((id) => {
                    const versions = PACKAGES.filter(each => each.id === id);
                    const latest = versions[versions.length - 1];
                    return {
                        id,
                        version: latest?.version,
                        title: latest?.title,
                        description: `${latest?.title ?? id} for tests`,
                        authors: [latest?.publisher],
                        versions: versions.map(each => ({ version: each.version, downloads: 0 })),
                    };
                }),
            });
            return;
        }
        const flat = /^\/flat\/([^/]+)\/(?:index\.json|([^/]+)\/([^/]+))$/.exec(url.pathname);
        if (flat) {
            const [, id, version, file] = flat;
            const matching = PACKAGES.filter(each => each.id.toLowerCase() === id);
            if (!version) {
                json({ versions: matching.map(each => each.version).reverse() });
                return;
            }
            const found = matching.find(each => each.version === version);
            if (found && file?.endsWith('.nuspec')) {
                response.writeHead(200, { 'Content-Type': 'application/xml' });
                response.end(`<?xml version="1.0"?><package><metadata><id>${found.id}</id><version>${found.version}</version><title>${found.title}</title><authors>${found.publisher}</authors><dependencies>${found.dependencies.map(each => `<dependency id="${each.id}" version="${each.version}" />`).join('')}</dependencies></metadata></package>`);
                return;
            }
            const bytes = nupkgs.get(`${id}/${version}`);
            if (bytes && file?.endsWith('.nupkg')) {
                response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length });
                response.end(Buffer.from(bytes));
                return;
            }
        }
        response.writeHead(404);
        response.end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    return {
        url: `http://127.0.0.1:${port}/v3/index.json`,
        requests,
        close: () => new Promise(resolve => server.close(() => resolve())),
    };
}
