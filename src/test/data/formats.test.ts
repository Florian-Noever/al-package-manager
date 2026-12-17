import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { AppFormat, readAppFile } from '../../extension/formats/appFile';
import { readNavxHeader } from '../../extension/formats/navx';
import { readNupkg } from '../../extension/formats/nupkg';
import { parseNuspec } from '../../extension/formats/nuspec';
import { buildAppFile, buildNupkg, buildReadyToRun, navxWrap } from '../support/builders';

const CORE = {
    id: '4b915d7e-c02a-435f-85ab-649086c1e002',
    name: 'Continia Core',
    publisher: 'Continia Software',
    version: '25.0.0.196196',
    application: '25.0.0.0',
    platform: '25.0.0.0',
    dependencies: [{ id: '58623bfa-0559-4bc2-ae1c-0979c29fd9e0', name: 'Intelligent Cloud Base', publisher: 'Microsoft', minVersion: '25.0.0.0' }],
};

describe('readNavxHeader', () => {
    it('reads the 40-byte header', () => {
        const header = readNavxHeader(buildAppFile(CORE));
        expect(header?.headerLength).toBe(40);
        expect(header?.formatVersion).toBe(2);
        expect(header?.packageGuid).toBe('00112233-4455-6677-8899-aabbccddeeff');
    });

    it('rejects other files', () => {
        expect(readNavxHeader(strToU8('PK not an app file at all, long enough to pass the size check'))).toBeUndefined();
    });
});

describe('readAppFile', () => {
    it('reads the manifest of a symbols app', () => {
        const info = readAppFile(buildAppFile(CORE));
        expect(info.format).toBe(AppFormat.app);
        expect(info.hasSource).toBe(false);
        expect(info.manifest).toMatchObject({
            id: CORE.id,
            name: 'Continia Core',
            publisher: 'Continia Software',
            version: '25.0.0.196196',
            application: '25.0.0.0',
            platform: '25.0.0.0',
            runtime: '14.0',
            target: 'Cloud',
            help: 'https://example.com/help',
            allowDebugging: true,
            includeSourceInSymbolFile: false,
            idRanges: [{ from: 50100, to: 50149 }],
            features: ['TRANSLATIONFILE'],
        });
        expect(info.manifest?.dependencies).toEqual([{
            id: '58623bfa-0559-4bc2-ae1c-0979c29fd9e0',
            name: 'Intelligent Cloud Base',
            publisher: 'Microsoft',
            minVersion: '25.0.0.0',
        }]);
    });

    it('detects source files and reads the logo when asked', () => {
        const logo = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
        const info = readAppFile(buildAppFile({ ...CORE, sourceFiles: ['src/Test.Codeunit.al'], logo: { path: 'logo/Logo.png', data: logo } }), { includeLogo: true });
        expect(info.hasSource).toBe(true);
        expect(info.logo?.mime).toBe('image/png');
        expect([...info.logo?.data ?? []]).toEqual([...logo]);
    });

    it('unwraps a ReadyToRun package to its inner app', () => {
        const inner = buildAppFile({ ...CORE, sourceFiles: ['src/A.al'] });
        const info = readAppFile(buildReadyToRun(inner, CORE));
        expect(info.format).toBe(AppFormat.readyToRun);
        expect(info.manifest?.name).toBe('Continia Core');
        expect(info.hasSource).toBe(true);
        expect(info.innerApp?.length).toBe(inner.length);
    });

    it('reports an encrypted runtime package without a manifest', () => {
        const info = readAppFile(navxWrap(new Uint8Array(200).fill(7)));
        expect(info.format).toBe(AppFormat.runtime);
        expect(info.manifest).toBeUndefined();
    });

    it('reports an unknown file', () => {
        expect(readAppFile(zipSync({ 'a.txt': strToU8('x') })).format).toBe(AppFormat.unknown);
    });
});

describe('nuspec and nupkg', () => {
    it('reads the Microsoft.Application meta package', () => {
        const nuspec = parseNuspec(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://schemas.microsoft.com/packaging/2010/07/nuspec.xsd">
    <metadata>
        <id>Microsoft.Application.symbols</id>
        <version>29.2.59433.59953</version>
        <title>Application</title>
        <description>Business processes.</description>
        <authors>Microsoft</authors>
        <dependencies>
            <dependency id="Microsoft.SystemApplication.symbols.63ca2fa4-4f03-4f2b-a480-172fef340d3f" version="[29.2.0.0,29.3.0.0)" />
            <dependency id="Microsoft.Platform.symbols" version="[29.0.0.0,29.1.0.0)" />
        </dependencies>
    </metadata>
    <files><file src="Microsoft_Application_29.2.59433.59953.app" target="Microsoft_Application_29.2.59433.59953.app" /></files>
</package>`);
        expect(nuspec).toMatchObject({ id: 'Microsoft.Application.symbols', version: '29.2.59433.59953', title: 'Application', authors: 'Microsoft' });
        expect(nuspec?.dependencies).toEqual([
            { id: 'Microsoft.SystemApplication.symbols.63ca2fa4-4f03-4f2b-a480-172fef340d3f', range: '[29.2.0.0,29.3.0.0)' },
            { id: 'Microsoft.Platform.symbols', range: '[29.0.0.0,29.1.0.0)' },
        ]);
    });

    it('reads grouped dependencies', () => {
        const nuspec = parseNuspec('<package><metadata><id>A</id><version>1.0.0</version><dependencies><group targetFramework="any"><dependency id="B" version="2.0" /></group></dependencies></metadata></package>');
        expect(nuspec?.dependencies).toEqual([{ id: 'B', range: '2.0' }]);
    });

    it('extracts the app file from a nupkg', () => {
        const app = buildAppFile(CORE);
        const content = readNupkg(buildNupkg({
            id: 'ContiniaSoftware.ContiniaCore.symbols.4b915d7e-c02a-435f-85ab-649086c1e002',
            version: '25.0.0.196196',
            appFileName: 'ContiniaSoftware_ContiniaCore_25.0.0.196196.app',
            app,
            dependencies: [{ id: 'Microsoft.Application.symbols', version: '25.0.0' }],
        }));
        expect(content.appEntryName).toBe('ContiniaSoftware_ContiniaCore_25.0.0.196196.app');
        expect(content.appBytes?.length).toBe(app.length);
        expect(content.nuspec?.dependencies).toEqual([{ id: 'Microsoft.Application.symbols', range: '25.0.0' }]);
    });
});
