export const PackageKind = {
    symbols: 'symbols',
    app: 'app',
    runtime: 'runtime',
} as const;
export type PackageKind = typeof PackageKind[keyof typeof PackageKind];

export const WellKnownApp = {
    application: 'c1335042-3002-4257-bf8a-75c898ccb1b8',
    platform: '8874ed3a-0643-4247-9ced-7a7002f7135d',
    baseApplication: '437dbf0e-84ff-417a-965d-ed2bb9650972',
    systemApplication: '63ca2fa4-4f03-4f2b-a480-172fef340d3f',
    businessFoundation: 'f3552374-a1f2-4356-848e-196002525837',
} as const;

export interface ParsedPackageId {
    readonly id: string;
    readonly publisher: string;
    readonly name: string;
    readonly country: string | undefined;
    readonly kind: PackageKind;
    readonly appId: string | undefined;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COUNTRY = /^(?:[A-Z]{2}|W1)$/;

export function isGuid(text: string): boolean {
    return GUID.test(text);
}

export function normalizeAppId(text: string): string {
    return text.trim().replace(/^\{|\}$/g, '').toLowerCase();
}

export function parsePackageId(id: string): ParsedPackageId {
    const tokens = id.split('.');
    let appId: string | undefined;
    let kind: PackageKind = PackageKind.app;
    let country: string | undefined;
    const rest: string[] = [];

    tokens.forEach((token, index) => {
        const lower = token.toLowerCase();
        if (index >= 1 && GUID.test(token)) {
            appId = lower;
        } else if (index >= 2 && lower === 'symbols') {
            kind = PackageKind.symbols;
        } else if (index >= 2 && lower.startsWith('runtime')) {
            kind = PackageKind.runtime;
        } else if (index >= 2 && COUNTRY.test(token)) {
            country = token === 'W1' ? undefined : token;
        } else {
            rest.push(token);
        }
    });

    const publisher = rest[0] ?? '';
    const name = rest.slice(1).join('.');
    return {
        id,
        publisher,
        name,
        country,
        kind,
        appId: appId ?? wellKnownAppId(publisher, name),
    };
}

export function fullAppIdFor(symbolsId: string): string | undefined {
    const tokens = symbolsId.split('.');
    const kept = tokens.filter((token, index) => index < 2 || token.toLowerCase() !== 'symbols');
    return kept.length === tokens.length ? undefined : kept.join('.');
}

export function normalizeIdPart(text: string): string {
    return text.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function isApplicationAppId(appId: string | undefined): boolean {
    return appId === WellKnownApp.application;
}

export function isPlatformAppId(appId: string | undefined): boolean {
    return appId === WellKnownApp.platform;
}

function wellKnownAppId(publisher: string, name: string): string | undefined {
    if (publisher.toLowerCase() !== 'microsoft') {
        return undefined;
    }
    switch (name.toLowerCase()) {
        case 'application':
            return WellKnownApp.application;
        case 'platform':
            return WellKnownApp.platform;
        default:
            return undefined;
    }
}
