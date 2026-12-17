import { unzipSync } from 'fflate';

export function listZipEntries(bytes: Uint8Array): string[] {
    const names: string[] = [];
    unzipSync(bytes, {
        filter: (file) => {
            names.push(file.name);
            return false;
        },
    });
    return names;
}

export function readZipEntries(bytes: Uint8Array, wanted: (name: string) => boolean): Map<string, Uint8Array> {
    return new Map(Object.entries(unzipSync(bytes, { filter: file => wanted(file.name) })));
}

export function findEntry(names: readonly string[], predicate: (lowerName: string) => boolean): string | undefined {
    return names.find(name => predicate(name.toLowerCase()));
}

export function decodeText(bytes: Uint8Array): string {
    return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
}
