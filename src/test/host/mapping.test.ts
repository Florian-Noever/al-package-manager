import { describe, expect, it } from 'vitest';

import { OriginKind } from '../../extension/core/model';
import { SearchIndex } from '../../extension/core/searchIndex';
import { describeOrigin, installedByApp, toPackageRow } from '../../extension/ui/mapping';
import { parseVersion } from '../../shared/alVersion';
import { must } from '../support/must';

import type { InstalledApp } from '../../extension/core/model';

function installed(appId: string, version: string): InstalledApp {
    return {
        key: `file:///c/${appId}_${version}.app`,
        cacheKey: 'file:///c',
        fileName: `${appId}_${version}.app`,
        appId,
        name: appId,
        publisher: 'P',
        version: must(parseVersion(version)),
        versionText: version,
        requirements: [],
        hasSource: false,
        format: 'app',
        size: 1,
        mtime: 1,
    };
}

describe('mapping', () => {
    it('keeps the newest installed version per app', () => {
        const map = installedByApp([installed('a', '1.0.0.0'), installed('a', '2.0.0.0'), installed('b', '1.0.0.0')]);
        expect(map.get('a')?.versionText).toBe('2.0.0.0');
        expect(map.size).toBe(2);
    });

    it('marks rows that have an update or a reference', () => {
        const index = new SearchIndex([{ sourceId: 's', id: 'Contoso.Lib.symbols.aaaaaaaa-0000-0000-0000-000000000001', title: 'Lib', description: '', authors: 'Contoso', latestVersion: '2.0.0.0', versionCount: 2 }]);
        const hit = must(index.search({ text: 'lib' }).hits[0]);
        const row = toPackageRow(hit, {
            installed: new Map([['aaaaaaaa-0000-0000-0000-000000000001', installed('aaaaaaaa-0000-0000-0000-000000000001', '1.0.0.0')]]),
            references: new Map([['aaaaaaaa-0000-0000-0000-000000000001', '1.0.0.0']]),
            sourceName: () => 'Source',
        });
        expect(row).toMatchObject({ installedVersion: '1.0.0.0', referencedVersion: '1.0.0.0', updateAvailable: true, sources: ['Source'] });
    });

    it('describes where a requirement comes from', () => {
        expect(describeOrigin({ kind: OriginKind.application, label: 'Sales' })).toBe('Sales (application)');
        expect(describeOrigin({ kind: OriginKind.transitive, label: 'Application 29.2' })).toBe('Application 29.2');
    });
});
