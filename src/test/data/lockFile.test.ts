import { describe, expect, it } from 'vitest';

import { formatLockFile, lockedPackages, mergePreferred, preferredVersions } from '../../extension/core/lockFile';
import { ResolutionKind } from '../../extension/core/missingAnalysis';
import { formatVersion, parseVersion } from '../../shared/alVersion';
import { must } from '../support/must';

import type { AppAnalysis, Resolution } from '../../extension/core/missingAnalysis';
import type { InstalledApp } from '../../extension/core/model';

const CORE = '4b915d7e-c02a-435f-85ab-649086c1e002';
const APPLICATION = 'c1335042-3002-4257-bf8a-75c898ccb1b8';

function installed(appId: string, name: string, publisher: string, version: string): Resolution {
    const app: InstalledApp = {
        key: `file:///cache/${name}.app`, cacheKey: 'file:///cache', fileName: `${name}.app`, appId, name, publisher,
        version: must(parseVersion(version)), versionText: version, requirements: [], hasSource: false, format: 'app', size: 1, mtime: 1,
    };
    return { kind: ResolutionKind.installed, installed: app };
}

const ANALYSIS: AppAnalysis = {
    missing: [],
    resolutions: new Map<string, Resolution>([
        [CORE, installed(CORE, 'Continia Core', 'Continia Software', '27.4.0.442535')],
        [APPLICATION, installed(APPLICATION, 'Application', 'Microsoft', '27.5.46862.47359')],
        ['11111111-2222-3333-4444-555555555555', { kind: ResolutionKind.missing }],
    ]),
    requiredBy: new Map(),
};

describe('lock files', () => {
    it('records the installed version of every resolved app, sorted by name', () => {
        const text = formatLockFile({ id: 'app-id', name: 'Sales Extension' }, lockedPackages(ANALYSIS));
        expect(JSON.parse(text)).toEqual({
            format: 1,
            app: { id: 'app-id', name: 'Sales Extension' },
            packages: {
                [APPLICATION]: { name: 'Application', publisher: 'Microsoft', version: '27.5.46862.47359' },
                [CORE]: { name: 'Continia Core', publisher: 'Continia Software', version: '27.4.0.442535' },
            },
        });
        expect(Object.keys((JSON.parse(text) as { packages: object }).packages)).toEqual([APPLICATION, CORE]);
        expect(text.endsWith('}\n')).toBe(true);
    });

    it('reads the locked versions back and ignores anything else', () => {
        const text = formatLockFile({ id: 'app-id', name: 'Sales' }, lockedPackages(ANALYSIS));
        const preferred = preferredVersions(text);
        expect([...preferred].map(([appId, version]) => [appId, formatVersion(version)])).toEqual([
            [APPLICATION, '27.5.46862.47359'],
            [CORE, '27.4.0.442535'],
        ]);
        expect(preferredVersions('{ "format": 2, "packages": {} }').size).toBe(0);
        expect(preferredVersions('{ "format": 1, "packages": { "not-a-guid": { "version": "1.0.0.0" } } }').size).toBe(0);
        expect(preferredVersions('nonsense').size).toBe(0);
    });

    it('keeps the higher version when two apps lock the same package', () => {
        const merged = mergePreferred([
            new Map([[CORE, must(parseVersion('27.0.0.1'))]]),
            new Map([[CORE, must(parseVersion('27.4.0.442535'))]]),
        ]);
        expect(formatVersion(must(merged.get(CORE)))).toBe('27.4.0.442535');
    });
});
