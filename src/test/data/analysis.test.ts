import { describe, expect, it } from 'vitest';

import { analyzeApp } from '../../extension/core/missingAnalysis';
import { OriginKind, rangeFromMinimum, requirementsFromAppJson } from '../../extension/core/model';
import { VersionBehaviour, behaviourFor, selectVersion } from '../../extension/core/versionPolicy';
import { parseVersion } from '../../shared/alVersion';
import { WellKnownApp } from '../../shared/packageId';
import { atLeast, parseRange } from '../../shared/versionRange';
import { must } from '../support/must';

import type { InstalledApp, Requirement, WorkspaceAppInfo } from '../../extension/core/model';
import type { AlVersion } from '../../shared/alVersion';

const v = (text: string): AlVersion => must(parseVersion(text));

function installed(appId: string, name: string, version: string, requirements: Requirement[] = []): InstalledApp {
    return {
        key: `file:///cache/${name}_${version}.app`,
        cacheKey: 'file:///cache',
        fileName: `${name}_${version}.app`,
        appId,
        name,
        publisher: 'Microsoft',
        version: v(version),
        versionText: version,
        requirements,
        hasSource: false,
        format: 'app',
        size: 1,
        mtime: 1,
    };
}

function requirement(appId: string, name: string, min: string, label = 'parent'): Requirement {
    return { appId, name, publisher: 'Microsoft', range: rangeFromMinimum(min), origin: { kind: OriginKind.transitive, label } };
}

function workspaceApp(key: string, appId: string, name: string, version: string, application?: string, dependencies: { id: string; name: string; version: string }[] = []): WorkspaceAppInfo {
    return {
        key,
        appId,
        name,
        publisher: 'Contoso',
        version: v(version),
        versionText: version,
        requirements: requirementsFromAppJson({
            id: appId,
            name,
            publisher: 'Contoso',
            version,
            application,
            platform: undefined,
            dependencies: dependencies.map((dependency, index) => ({ ...dependency, publisher: 'P', index, idProperty: 'id' as const })),
        }, key),
        cacheKeys: ['file:///cache'],
    };
}

const BASE = WellKnownApp.baseApplication;
const SYSTEM_APP = WellKnownApp.systemApplication;
const FOUNDATION = WellKnownApp.businessFoundation;
const APPLICATION = WellKnownApp.application;
const PLATFORM = WellKnownApp.platform;

const applicationApp = (version: string) => installed(APPLICATION, 'Application', version, [
    requirement(BASE, 'Base Application', '29.2.0.0', 'Application'),
    requirement(SYSTEM_APP, 'System Application', '29.2.0.0', 'Application'),
    requirement(FOUNDATION, 'Business Foundation', '29.2.0.0', 'Application'),
    requirement(PLATFORM, 'System', '29.0.0.0', 'Application'),
]);

describe('analyzeApp', () => {
    const app = workspaceApp('file:///ws/a/app.json', 'aaaaaaaa-0000-0000-0000-000000000001', 'Sales Ext', '1.0.0.0', '29.0.0.0');

    it('reports the whole Microsoft tree as missing for an empty cache', () => {
        const result = analyzeApp(app, [], [app]);
        expect(result.missing.map(item => item.name)).toEqual(['Application']);
    });

    it('follows the Application app to its own dependencies', () => {
        const result = analyzeApp(app, [applicationApp('29.2.59433.59953')], [app]);
        expect(result.missing.map(item => item.name)).toEqual(['Base Application', 'Business Foundation', 'System', 'System Application']);
        const base = result.missing.find(item => item.appId === BASE);
        expect(base?.requiredBy).toEqual([{ kind: OriginKind.transitive, label: 'Application' }]);
    });

    it('is satisfied when the cache holds the closure', () => {
        const cache = [
            applicationApp('29.2.59433.59953'),
            installed(BASE, 'Base Application', '29.2.59433.59953'),
            installed(SYSTEM_APP, 'System Application', '29.2.59433.59953'),
            installed(FOUNDATION, 'Business Foundation', '29.2.59433.59953'),
            installed(PLATFORM, 'System', '29.0.59842.0'),
        ];
        expect(analyzeApp(app, cache, [app]).missing).toEqual([]);
    });

    it('reports a cached version that is too old', () => {
        const old = workspaceApp('file:///ws/b/app.json', 'bbbbbbbb-0000-0000-0000-000000000002', 'B', '1.0.0.0', undefined, [
            { id: '4b915d7e-c02a-435f-85ab-649086c1e002', name: 'Continia Core', version: '29.0.0.0' },
        ]);
        const result = analyzeApp(old, [installed('4b915d7e-c02a-435f-85ab-649086c1e002', 'Continia Core', '27.0.0.0')], [old]);
        expect(result.missing).toHaveLength(1);
        expect(result.missing[0]).toMatchObject({ name: 'Continia Core', installedVersion: '27.0.0.0' });
    });

    it('treats another workspace app as satisfied, but still needs its dependencies', () => {
        const library = workspaceApp('file:///ws/lib/app.json', 'cccccccc-0000-0000-0000-000000000003', 'Library', '2.0.0.0', undefined, [
            { id: '4b915d7e-c02a-435f-85ab-649086c1e002', name: 'Continia Core', version: '29.0.0.0' },
        ]);
        const consumer = workspaceApp('file:///ws/app/app.json', 'dddddddd-0000-0000-0000-000000000004', 'Consumer', '1.0.0.0', undefined, [
            { id: 'cccccccc-0000-0000-0000-000000000003', name: 'Library', version: '1.0.0.0' },
        ]);
        const result = analyzeApp(consumer, [], [library, consumer]);
        expect(result.missing.map(item => item.name)).toEqual(['Continia Core']);
        expect(result.missing[0]?.requiredBy[0]?.label).toBe('Library');
    });

    it('uses the highest minimum from all requirers', () => {
        const consumer = workspaceApp('file:///ws/app/app.json', 'dddddddd-0000-0000-0000-000000000004', 'Consumer', '1.0.0.0', undefined, [
            { id: 'eeeeeeee-0000-0000-0000-000000000005', name: 'Dep', version: '1.0.0.0' },
            { id: 'ffffffff-0000-0000-0000-000000000006', name: 'Other', version: '1.0.0.0' },
        ]);
        const cache = [
            installed('eeeeeeee-0000-0000-0000-000000000005', 'Dep', '1.5.0.0'),
            installed('ffffffff-0000-0000-0000-000000000006', 'Other', '1.0.0.0', [requirement('eeeeeeee-0000-0000-0000-000000000005', 'Dep', '2.0.0.0', 'Other')]),
        ];
        const result = analyzeApp(consumer, cache, [consumer]);
        expect(result.missing).toHaveLength(1);
        expect(result.missing[0]).toMatchObject({ name: 'Dep', installedVersion: '1.5.0.0' });
    });
});

describe('selectVersion', () => {
    const available = ['25.0.0.196196', '25.1.0.200000', '25.3.1.1', '26.0.0.1', '29.2.0.290884'].map(v);
    const options = { exactFirst: true, sameMajorFallback: true, includePrerelease: false };

    it('prefers an exact match like AL', () => {
        expect(selectVersion(available, atLeast(v('25.1.0.200000')), { ...options, behaviour: VersionBehaviour.highestMinor })).toEqual(v('25.1.0.200000'));
    });

    it('takes the newest in the same major by default', () => {
        expect(selectVersion(available, atLeast(v('25.0.0.0')), { ...options, behaviour: VersionBehaviour.highestMinor })).toEqual(v('25.3.1.1'));
    });

    it('takes the newest patch in the same minor when the minor is enforced', () => {
        expect(selectVersion(available, atLeast(v('25.1.0.0')), { ...options, behaviour: VersionBehaviour.highestPatch })).toEqual(v('25.1.0.200000'));
        expect(selectVersion(available, atLeast(v('25.2.0.0')), { ...options, behaviour: VersionBehaviour.highestPatch })).toEqual(v('25.3.1.1'));
    });

    it('supports lowest and highest', () => {
        expect(selectVersion(available, atLeast(v('25.0.0.0')), { ...options, exactFirst: false, behaviour: VersionBehaviour.lowest })).toEqual(v('25.0.0.196196'));
        expect(selectVersion(available, atLeast(v('25.0.0.0')), { ...options, behaviour: VersionBehaviour.highest })).toEqual(v('29.2.0.290884'));
    });

    it('respects upper bounds from Microsoft ranges', () => {
        expect(selectVersion(available, must(parseRange('[25.0.0.0,26.0.0.0)')), { ...options, behaviour: VersionBehaviour.highest })).toEqual(v('25.3.1.1'));
    });

    it('skips prereleases unless asked', () => {
        const withBeta = [...available, v('29.3.0.0-beta')];
        expect(selectVersion(withBeta, atLeast(v('29.0.0.0')), { ...options, behaviour: VersionBehaviour.highest })).toEqual(v('29.2.0.290884'));
        expect(selectVersion(withBeta, atLeast(v('29.0.0.0')), { ...options, includePrerelease: true, behaviour: VersionBehaviour.highest })).toEqual(v('29.3.0.0-beta'));
    });

    it('maps the settings like AL', () => {
        expect(behaviourFor('followAl', false)).toEqual({ behaviour: VersionBehaviour.highestMinor, exactFirst: true });
        expect(behaviourFor('followAl', true)).toEqual({ behaviour: VersionBehaviour.highestPatch, exactFirst: true });
        expect(behaviourFor('lowest', true)).toEqual({ behaviour: VersionBehaviour.lowest, exactFirst: false });
    });
});
