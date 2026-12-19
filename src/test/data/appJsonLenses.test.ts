import { describe, expect, it } from 'vitest';

import { appJsonLenses } from '../../extension/core/appJsonLenses';
import { ResolutionKind } from '../../extension/core/missingAnalysis';
import { OriginKind } from '../../extension/core/model';
import { parseVersion } from '../../shared/alVersion';
import { WellKnownApp } from '../../shared/packageId';
import { atLeast } from '../../shared/versionRange';
import { must } from '../support/must';

import type { AppAnalysis, Resolution } from '../../extension/core/missingAnalysis';
import type { InstalledApp } from '../../extension/core/model';

const CORE = '4b915d7e-c02a-435f-85ab-649086c1e002';
const BANKING = '0ecdfda1-ed72-415c-b929-093b2e2e98ad';
const LIBRARY = '11111111-2222-3333-4444-555555555555';

const TEXT = `{
    "id": "99999999-2222-3333-4444-555555555555",
    "name": "Sales Extension",
    "application": "27.0.0.0",
    "platform": "27.0.0.0",
    "dependencies": [
        { "id": "${CORE.toUpperCase()}", "name": "Continia Core", "publisher": "Continia Software", "version": "27.0.0.0" },
        { "appId": "${BANKING}", "name": "Continia Banking", "publisher": "Continia Software", "version": "27.0.0.0" },
        { "id": "${LIBRARY}", "name": "Library", "publisher": "Contoso", "version": "1.0.0.0" },
        { "id": "not-a-guid", "name": "Broken" }
    ]
}`;

function installed(appId: string, name: string, version: string): Resolution {
    const app: InstalledApp = {
        key: `file:///cache/${name}.app`,
        cacheKey: 'file:///cache',
        fileName: `${name}.app`,
        appId,
        name,
        publisher: 'Microsoft',
        version: must(parseVersion(version)),
        versionText: version,
        requirements: [],
        hasSource: false,
        format: 'app',
        size: 1,
        mtime: 1,
    };
    return { kind: ResolutionKind.installed, installed: app };
}

const ANALYSIS: AppAnalysis = {
    missing: [{
        appId: BANKING,
        name: 'Continia Banking',
        publisher: 'Continia Software',
        range: atLeast(must(parseVersion('27.0.0.0'))),
        requiredBy: [{ kind: OriginKind.dependency, label: 'Sales Extension' }],
        installedVersion: undefined,
    }],
    resolutions: new Map<string, Resolution>([
        [WellKnownApp.application, installed(WellKnownApp.application, 'Application', '27.5.46862.47359')],
        [WellKnownApp.platform, installed(WellKnownApp.platform, 'System', '27.0.46760.0')],
        [CORE, installed(CORE, 'Continia Core', '27.4.0.442535')],
        [BANKING, { kind: ResolutionKind.missing }],
        [LIBRARY, { kind: ResolutionKind.workspace, workspaceApp: { key: 'lib', appId: LIBRARY, name: 'Library', publisher: 'Contoso', version: undefined, versionText: '1.0.0.0', requirements: [], cacheKeys: [] } }],
    ]),
    requiredBy: new Map(),
};

function lineOf(offset: number): number {
    return TEXT.slice(0, offset).split('\n').length - 1;
}

describe('appJsonLenses', () => {
    it('labels application, platform and every dependency on its own line', () => {
        const lenses = appJsonLenses({ text: TEXT, analysis: ANALYSIS, updates: undefined });
        const byLine = lenses.map(lens => [lineOf(lens.offset), lens.title]);
        expect(byLine).toEqual([
            [3, '✓ 27.5.46862.47359 installed'],
            [4, '✓ 27.0.46760.0 installed'],
            [5, '⚠ 1 of 5 packages missing: restore'],
            [5, 'Check for updates'],
            [6, '✓ 27.4.0.442535 installed'],
            [7, '⚠ missing, needs ≥ 27.0.0.0: restore'],
            [8, '✓ in this workspace (Library)'],
        ]);
    });

    it('offers restore and update actions', () => {
        const lenses = appJsonLenses({ text: TEXT, analysis: ANALYSIS, updates: new Map([[CORE, '27.6.0.552663']]) });
        expect(lenses.find(lens => lens.title === '⚠ 1 of 5 packages missing: restore')?.action).toEqual({ kind: 'restore', appIds: [] });
        expect(lenses.find(lens => lens.title.startsWith('⚠ missing'))?.action).toEqual({ kind: 'restore', appIds: [BANKING] });
        expect(lenses.find(lens => lens.title === '↑ 27.6.0.552663 available')?.action).toEqual({ kind: 'update', appId: CORE });
        expect(lenses.find(lens => lens.title === '✓ 27.4.0.442535 installed')?.action).toEqual({ kind: 'show', appId: CORE });
        expect(lenses.find(lens => lens.title === '↑ 1 update available')).toBeDefined();
    });

    it('says when everything is present and up to date', () => {
        const complete: AppAnalysis = { ...ANALYSIS, missing: [], resolutions: new Map([...ANALYSIS.resolutions].filter(([appId]) => appId !== BANKING)) };
        const titles = appJsonLenses({ text: TEXT, analysis: complete, updates: new Map() }).map(lens => lens.title);
        expect(titles).toContain('✓ all 4 packages present');
        expect(titles).toContain('Up to date');
    });

    it('shows an installed version that is too old', () => {
        const tooOld: AppAnalysis = { ...ANALYSIS, missing: [{ ...ANALYSIS.missing[0], installedVersion: '26.0.0.0' }] };
        expect(appJsonLenses({ text: TEXT, analysis: tooOld, updates: undefined }).map(lens => lens.title)).toContain('⚠ 26.0.0.0 installed, needs ≥ 27.0.0.0: restore');
    });

    it('gives nothing for text that is not JSON', () => {
        expect(appJsonLenses({ text: '', analysis: ANALYSIS, updates: undefined })).toEqual([]);
    });
});
