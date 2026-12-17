import { strToU8, zipSync } from 'fflate';

export interface AppSpec {
    readonly id: string;
    readonly name: string;
    readonly publisher: string;
    readonly version: string;
    readonly application?: string;
    readonly platform?: string;
    readonly dependencies?: readonly { id: string; name: string; publisher: string; minVersion: string }[];
    readonly logo?: { path: string; data: Uint8Array };
    readonly sourceFiles?: readonly string[];
}

export function manifestXml(spec: AppSpec): string {
    const attributes = [
        `Id="${spec.id}"`,
        `Name="${spec.name}"`,
        `Publisher="${spec.publisher}"`,
        'Brief="A test app"',
        'Description="Long description"',
        `Version="${spec.version}"`,
        spec.platform ? `Platform="${spec.platform}"` : '',
        spec.application ? `Application="${spec.application}"` : '',
        spec.logo ? `Logo="/${spec.logo.path}"` : '',
        'Runtime="14.0"',
        'Target="Cloud"',
        'Help="https://example.com/help"',
    ].filter(attribute => attribute !== '').join(' ');
    const dependencies = (spec.dependencies ?? [])
        .map(dependency => `<Dependency Id="${dependency.id}" Name="${dependency.name}" Publisher="${dependency.publisher}" MinVersion="${dependency.minVersion}" CompatibilityId="0.0.0.0" />`)
        .join('');
    return `<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/navx/2015/manifest">
  <App ${attributes} />
  <IdRanges><IdRange MinObjectId="50100" MaxObjectId="50149" /></IdRanges>
  <Dependencies>${dependencies}</Dependencies>
  <InternalsVisibleTo />
  <Features><Feature>TRANSLATIONFILE</Feature></Features>
  <ResourceExposurePolicy AllowDebugging="true" AllowDownloadingSource="false" IncludeSourceInSymbolFile="false" />
  <Build By="test" Timestamp="2026-01-01T00:00:00Z" CompilerVersion="16.0.0.0" />
</Package>`;
}

export function navxWrap(zip: Uint8Array, guid = '00112233-4455-6677-8899-aabbccddeeff'): Uint8Array {
    const header = new Uint8Array(40);
    const view = new DataView(header.buffer);
    header.set([0x4e, 0x41, 0x56, 0x58], 0);
    view.setUint32(4, 40, true);
    view.setUint32(8, 2, true);
    header.set(guidBytes(guid), 12);
    view.setBigUint64(28, BigInt(zip.length), true);
    header.set([0x4e, 0x41, 0x56, 0x58], 36);
    const result = new Uint8Array(40 + zip.length);
    result.set(header, 0);
    result.set(zip, 40);
    return result;
}

export function buildAppFile(spec: AppSpec): Uint8Array {
    const entries: Record<string, Uint8Array> = {
        'NavxManifest.xml': strToU8(manifestXml(spec)),
        'SymbolReference.json': strToU8('{}'),
    };
    if (spec.logo) {
        entries[spec.logo.path] = spec.logo.data;
    }
    for (const file of spec.sourceFiles ?? []) {
        entries[file] = strToU8('codeunit 50100 Test { }');
    }
    return navxWrap(zipSync(entries));
}

export function buildReadyToRun(inner: Uint8Array, spec: AppSpec): Uint8Array {
    const innerName = `${spec.id.replace(/-/g, '')}_${spec.version}_29_29022.app`;
    return navxWrap(zipSync({
        'readytorunappmanifest.json': strToU8(JSON.stringify({
            EmbeddedAppId: spec.id,
            EmbeddedAppName: spec.name,
            EmbeddedAppPublisher: spec.publisher,
            EmbeddedAppVersion: spec.version,
            EmbeddedAppFileName: innerName,
        })),
        [innerName]: inner,
        'publishedartifacts/app.dll': new Uint8Array([1, 2, 3]),
    }));
}

export interface NupkgSpec {
    readonly id: string;
    readonly version: string;
    readonly title?: string;
    readonly authors?: string;
    readonly dependencies?: readonly { id: string; version: string }[];
    readonly appFileName?: string;
    readonly app?: Uint8Array;
}

export function nuspecXml(spec: NupkgSpec): string {
    const dependencies = (spec.dependencies ?? [])
        .map(dependency => `<dependency id="${dependency.id}" version="${dependency.version}" />`)
        .join('');
    return `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://schemas.microsoft.com/packaging/2013/05/nuspec.xsd">
  <metadata>
    <id>${spec.id}</id>
    <version>${spec.version}</version>
    <title>${spec.title ?? spec.id}</title>
    <authors>${spec.authors ?? 'Test'}</authors>
    <description>Test package</description>
    <dependencies>${dependencies}</dependencies>
  </metadata>
</package>`;
}

export function buildNupkg(spec: NupkgSpec): Uint8Array {
    const entries: Record<string, Uint8Array> = {
        [`${spec.id}.nuspec`]: strToU8(nuspecXml(spec)),
        '[Content_Types].xml': strToU8('<Types />'),
    };
    if (spec.app) {
        entries[spec.appFileName ?? 'App.app'] = spec.app;
    }
    return zipSync(entries);
}

function guidBytes(guid: string): number[] {
    const hex = guid.replace(/-/g, '');
    const bytes = Array.from({ length: 16 }, (_, index) => Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16));
    const reorder = [3, 2, 1, 0, 5, 4, 7, 6, 8, 9, 10, 11, 12, 13, 14, 15];
    return reorder.map(index => bytes[index] ?? 0);
}
