import { describe, expect, it } from 'vitest';

import { fitsTarget, requiredApplication, requirementLabel, targetFor } from '../../extension/core/compatibility';
import { SourcePackageCatalog } from '../../extension/feeds/packageCatalog';
import { parseVersion } from '../../shared/alVersion';
import { parsePackageId } from '../../shared/packageId';
import { atLeast } from '../../shared/versionRange';
import { must } from '../support/must';

import type { BusinessCentralTarget } from '../../extension/core/compatibility';
import type { NuGetSource, RegistrationVersion } from '../../extension/feeds/nugetSource';

const CORE = 'ContiniaSoftware.ContiniaCore.symbols.4b915d7e-c02a-435f-85ab-649086c1e002';
const v = (text: string) => must(parseVersion(text));
const dependency = (packageId: string, minimum: string) => ({ packageId, range: atLeast(v(minimum)) });
const target = (application: string, enforceMinor = false): BusinessCentralTarget => ({ application: v(application), enforceMinor, apps: ['Sales Extension'] });

describe('targetFor', () => {
    it('takes the lowest application of the apps', () => {
        const found = targetFor([
            { name: 'Sales', application: '27.0.0.0', platform: '27.0.0.0' },
            { name: 'Tests', application: '26.0.0.0', platform: '26.0.0.0' },
        ], false);
        expect(found?.application.major).toBe(26);
        expect(found?.apps).toEqual(['Sales', 'Tests']);
    });

    it('falls back to platform and ignores placeholder versions', () => {
        expect(targetFor([{ name: 'Old', application: undefined, platform: '25.0.0.0' }], true)?.application.major).toBe(25);
        expect(targetFor([{ name: 'Placeholder', application: undefined, platform: '1.0.0.0' }], false)).toBeUndefined();
        expect(targetFor([], false)).toBeUndefined();
    });
});

describe('requiredApplication', () => {
    it('reads the Application dependency of an AppSource package', () => {
        const required = requiredApplication(CORE, v('29.2.0.290884'), [
            dependency('Microsoft.Platform.symbols', '29.0.0'),
            dependency('Microsoft.Application.symbols', '29.0.0'),
        ]);
        expect(required?.major).toBe(29);
    });

    it('falls back to the Platform dependency', () => {
        expect(requiredApplication(CORE, v('25.0.0.1'), [dependency('Microsoft.Platform.symbols', '25.0.0')])?.major).toBe(25);
        expect(requiredApplication(CORE, v('25.0.0.1'), [])).toBeUndefined();
        expect(requiredApplication(CORE, v('25.0.0.1'), undefined)).toBeUndefined();
    });

    it('takes a Microsoft app\'s own version and leaves Application and Platform alone', () => {
        expect(requiredApplication('Microsoft.BaseApplication.DE.symbols.437dbf0e-84ff-417a-965d-ed2bb9650972', v('28.1.0.0'), undefined)).toEqual(v('28.1.0.0'));
        expect(requiredApplication('Microsoft.Application.DE.symbols', v('29.0.0.0'), undefined)).toBeUndefined();
        expect(requiredApplication('Microsoft.Platform.symbols', v('29.0.0.0'), undefined)).toBeUndefined();
    });
});

describe('fitsTarget', () => {
    it('allows older and same major versions', () => {
        expect(fitsTarget(v('25.0.0.0'), target('27.0.0.0'))).toBe(true);
        expect(fitsTarget(v('27.5.0.0'), target('27.0.0.0'))).toBe(true);
        expect(fitsTarget(undefined, target('27.0.0.0'))).toBe(true);
        expect(fitsTarget(v('30.0.0.0'), undefined)).toBe(true);
    });

    it('rejects a newer major, and a newer minor when minors are enforced', () => {
        expect(fitsTarget(v('29.0.0.0'), target('27.0.0.0'))).toBe(false);
        expect(fitsTarget(v('27.5.0.0'), target('27.0.0.0', true))).toBe(false);
        expect(fitsTarget(v('27.0.5.0'), target('27.0.0.0', true))).toBe(true);
    });

    it('names the Business Central version that is needed', () => {
        expect(requirementLabel(v('29.0.0.0'), target('27.0.0.0'))).toBe('29');
        expect(requirementLabel(v('27.5.0.0'), target('27.0.0.0', true))).toBe('27.5');
        expect(requirementLabel(v('28.5.0.0'), target('27.0.0.0', true))).toBe('28');
    });
});

describe('SourcePackageCatalog.dependenciesByVersion', () => {
    function sourceWith(id: string, registration: RegistrationVersion[], calls: string[]): NuGetSource {
        return {
            id,
            registration: (packageId: string) => {
                calls.push(`${id}:${packageId}`);
                return Promise.resolve(registration);
            },
        } as unknown as NuGetSource;
    }

    const entry = (version: string, application: string): RegistrationVersion => ({
        version,
        published: undefined,
        listed: true,
        dependencies: [{ id: 'Microsoft.Application.symbols', range: `[${application}, )` }],
        packageContent: undefined,
        deprecated: false,
    });

    it('maps every version to its dependencies from the first source that knows the package, once', async () => {
        const calls: string[] = [];
        const catalog = new SourcePackageCatalog([sourceWith('empty', [], calls), sourceWith('as', [entry('27.6.0.552663', '27.0.0'), entry('29.2.0.290884', '29.0.0')], calls)]);
        const candidate = { packageId: CORE, parsed: parsePackageId(CORE), sourceIds: ['empty', 'as'] };
        const first = await catalog.dependenciesByVersion(candidate);
        await catalog.dependenciesByVersion(candidate);
        expect(first.get('29.2.0.290884')?.[0]?.range.min?.major).toBe(29);
        expect(first.get('27.6.0.552663')?.[0]?.packageId).toBe('Microsoft.Application.symbols');
        expect(calls).toEqual([`empty:${CORE}`, `as:${CORE}`]);
    });
});
