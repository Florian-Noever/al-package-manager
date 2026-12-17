import { parseNuspec } from './nuspec';
import { decodeText, listZipEntries, readZipEntries } from './zip';

import type { NuspecInfo } from './nuspec';

export interface NupkgContent {
    readonly nuspec: NuspecInfo | undefined;
    readonly appEntryName: string | undefined;
    readonly appBytes: Uint8Array | undefined;
}

export function readNupkg(bytes: Uint8Array): NupkgContent {
    const names = listZipEntries(bytes);
    const nuspecName = names.find(name => !name.includes('/') && name.toLowerCase().endsWith('.nuspec'));
    const appNames = names.filter(name => name.toLowerCase().endsWith('.app'));
    const appEntryName = appNames.find(name => !name.includes('/')) ?? appNames[0];
    const entries = readZipEntries(bytes, name => name === nuspecName || name === appEntryName);
    const nuspecBytes = nuspecName ? entries.get(nuspecName) : undefined;
    return {
        nuspec: nuspecBytes ? parseNuspec(decodeText(nuspecBytes)) : undefined,
        appEntryName,
        appBytes: appEntryName ? entries.get(appEntryName) : undefined,
    };
}
