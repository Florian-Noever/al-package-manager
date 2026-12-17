import { describe, expect, it } from 'vitest';

import { appFileName } from '../../shared/appFileName';
import { PackageKind, WellKnownApp, fullAppIdFor, normalizeIdPart, parsePackageId } from '../../shared/packageId';

describe('parsePackageId', () => {
    it('reads an AppSource symbols package', () => {
        expect(parsePackageId('ContiniaSoftware.ContiniaCore.symbols.4b915d7e-c02a-435f-85ab-649086c1e002')).toEqual({
            id: 'ContiniaSoftware.ContiniaCore.symbols.4b915d7e-c02a-435f-85ab-649086c1e002',
            publisher: 'ContiniaSoftware',
            name: 'ContiniaCore',
            country: undefined,
            kind: PackageKind.symbols,
            appId: '4b915d7e-c02a-435f-85ab-649086c1e002',
        });
    });

    it('reads a country variant', () => {
        const parsed = parsePackageId('Microsoft.BaseApplication.DE.symbols.437dbf0e-84ff-417a-965d-ed2bb9650972');
        expect(parsed.country).toBe('DE');
        expect(parsed.kind).toBe(PackageKind.symbols);
        expect(parsed.appId).toBe(WellKnownApp.baseApplication);
    });

    it('reads a full app from MSApps', () => {
        const parsed = parsePackageId('Microsoft.IntelligentCloudBase.58623bfa-0559-4bc2-ae1c-0979c29fd9e0');
        expect(parsed.kind).toBe(PackageKind.app);
        expect(parsed.name).toBe('IntelligentCloudBase');
    });

    it('maps the Application and Platform packages to their app IDs', () => {
        expect(parsePackageId('Microsoft.Application.symbols').appId).toBe(WellKnownApp.application);
        expect(parsePackageId('Microsoft.Application.AT.symbols')).toMatchObject({ appId: WellKnownApp.application, country: 'AT' });
        expect(parsePackageId('Microsoft.Platform.symbols').appId).toBe(WellKnownApp.platform);
        expect(parsePackageId('Microsoft.Application').appId).toBe(WellKnownApp.application);
    });

    it('keeps names that contain hyphens or country-like letters', () => {
        const parsed = parsePackageId('AxiansHealthcare.ZorgERP-Continia.symbols.77207c9d-baaa-491c-8d22-6e27568dd038');
        expect(parsed.name).toBe('ZorgERP-Continia');
        expect(parsePackageId('Contoso.AT.symbols').name).toBe('AT');
    });

    it('recognises runtime packages', () => {
        expect(parsePackageId('Contoso.MyApp.runtime-25-0-1-0.00000000-0000-0000-0000-000000000001').kind).toBe(PackageKind.runtime);
    });
});

describe('fullAppIdFor', () => {
    it('drops the symbols tag', () => {
        expect(fullAppIdFor('Microsoft.BaseApplication.DE.symbols.437dbf0e-84ff-417a-965d-ed2bb9650972'))
            .toBe('Microsoft.BaseApplication.DE.437dbf0e-84ff-417a-965d-ed2bb9650972');
        expect(fullAppIdFor('Microsoft.Platform.symbols')).toBe('Microsoft.Platform');
        expect(fullAppIdFor('Microsoft.IntelligentCloudBase.58623bfa-0559-4bc2-ae1c-0979c29fd9e0')).toBeUndefined();
    });
});

describe('names', () => {
    it('normalizes like BcContainerHelper', () => {
        expect(normalizeIdPart('Continia Software')).toBe('ContiniaSoftware');
        expect(normalizeIdPart('Zorg ERP - Continia (NL)')).toBe('ZorgERP-ContiniaNL');
    });

    it('builds AL file names from the manifest', () => {
        expect(appFileName('Microsoft', 'Base Application', '29.2.59433.59953')).toBe('Microsoft_Base Application_29.2.59433.59953.app');
        expect(appFileName('A/B', 'C: D?', '1.0.0.0')).toBe('A_B_C_ D__1.0.0.0.app');
    });
});
