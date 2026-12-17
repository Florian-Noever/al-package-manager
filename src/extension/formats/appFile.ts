import { parseManifest } from './manifest';
import { navxContent, readNavxHeader } from './navx';
import { decodeText, findEntry, listZipEntries, readZipEntries } from './zip';

import type { AppManifest } from './manifest';

export const AppFormat = {
    app: 'app',
    readyToRun: 'readyToRun',
    runtime: 'runtime',
    unknown: 'unknown',
} as const;
export type AppFormat = typeof AppFormat[keyof typeof AppFormat];

export interface AppLogo {
    readonly mime: string;
    readonly data: Uint8Array;
}

export interface AppFileInfo {
    readonly format: AppFormat;
    readonly manifest: AppManifest | undefined;
    readonly packageGuid: string | undefined;
    readonly hasSource: boolean;
    readonly logo?: AppLogo;
    readonly innerApp?: Uint8Array;
}

export interface ReadAppOptions {
    readonly includeLogo?: boolean;
}

const READY_TO_RUN_MANIFEST = 'readytorunappmanifest.json';
const MAX_NESTING = 2;

export function readAppFile(bytes: Uint8Array, options: ReadAppOptions = {}): AppFileInfo {
    return readLevel(bytes, options, 0);
}

function readLevel(bytes: Uint8Array, options: ReadAppOptions, depth: number): AppFileInfo {
    const header = readNavxHeader(bytes);
    if (!header) {
        return { format: AppFormat.unknown, manifest: undefined, packageGuid: undefined, hasSource: false };
    }
    const content = navxContent(bytes, header);
    let names: string[];
    try {
        names = listZipEntries(content);
    } catch {
        return { format: AppFormat.runtime, manifest: undefined, packageGuid: header.packageGuid, hasSource: false };
    }

    const readyToRun = findEntry(names, name => name === READY_TO_RUN_MANIFEST);
    if (readyToRun && depth < MAX_NESTING) {
        const inner = readInnerApp(content, names, readyToRun);
        if (inner) {
            const info = readLevel(inner, options, depth + 1);
            return { ...info, format: AppFormat.readyToRun, innerApp: inner };
        }
    }

    const manifestName = findEntry(names, name => name === 'navxmanifest.xml');
    const entries = readZipEntries(content, name => name === manifestName);
    const manifestBytes = manifestName ? entries.get(manifestName) : undefined;
    const manifest = manifestBytes ? parseManifest(decodeText(manifestBytes)) : undefined;
    const logo = options.includeLogo && manifest?.logo ? readLogo(content, names, manifest.logo) : undefined;

    return {
        format: AppFormat.app,
        manifest,
        packageGuid: header.packageGuid,
        hasSource: names.some(name => name.toLowerCase().endsWith('.al')),
        ...(logo ? { logo } : {}),
    };
}

function readInnerApp(content: Uint8Array, names: readonly string[], manifestName: string): Uint8Array | undefined {
    const manifestEntries = readZipEntries(content, name => name === manifestName);
    const manifestBytes = manifestEntries.get(manifestName);
    let innerName: string | undefined;
    if (manifestBytes) {
        try {
            const parsed = JSON.parse(decodeText(manifestBytes)) as { EmbeddedAppFileName?: unknown };
            if (typeof parsed.EmbeddedAppFileName === 'string') {
                innerName = names.find(name => name.toLowerCase() === (parsed.EmbeddedAppFileName as string).toLowerCase());
            }
        } catch {
            innerName = undefined;
        }
    }
    innerName ??= names.find(name => name.toLowerCase().endsWith('.app') && !name.includes('/'));
    if (!innerName) {
        return undefined;
    }
    const wanted = innerName;
    return readZipEntries(content, name => name === wanted).get(wanted);
}

function readLogo(content: Uint8Array, names: readonly string[], logoPath: string): AppLogo | undefined {
    const normalized = logoPath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    const entryName = names.find(name => name.toLowerCase() === normalized);
    if (!entryName) {
        return undefined;
    }
    const data = readZipEntries(content, name => name === entryName).get(entryName);
    const mime = mimeFor(entryName);
    return data && mime ? { mime, data } : undefined;
}

function mimeFor(name: string): string | undefined {
    const extension = name.toLowerCase().split('.').pop();
    switch (extension) {
        case 'png':
            return 'image/png';
        case 'jpg':
        case 'jpeg':
            return 'image/jpeg';
        case 'gif':
            return 'image/gif';
        case 'bmp':
            return 'image/bmp';
        case 'svg':
            return 'image/svg+xml';
        default:
            return undefined;
    }
}
