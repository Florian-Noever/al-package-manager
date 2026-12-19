import { describe, expect, it } from 'vitest';

import { consolidationGroups } from '../../extension/core/consolidate';

import type { AppJson } from '../../extension/core/appJson';

const CORE = '4b915d7e-c02a-435f-85ab-649086c1e002';
const LIB = '11111111-2222-3333-4444-555555555555';

function app(key: string, application: string, dependencies: [string, string, string][], platform = application): { key: string; appJson: AppJson } {
    return {
        key,
        appJson: {
            id: `${key}-id`,
            name: key,
            publisher: 'Contoso',
            version: '1.0.0.0',
            application,
            platform,
            dependencies: dependencies.map(([id, name, version], index) => ({ id, name, publisher: 'Continia Software', version, index, idProperty: 'id' })),
        },
    };
}

describe('consolidationGroups', () => {
    it('lists what the apps reference at different versions, newest version first', () => {
        const groups = consolidationGroups([
            app('Sales', '27.0.0.0', [[CORE, 'Continia Core', '27.0.0.0'], [LIB, 'Library', '1.0.0.0']]),
            app('Tests', '26.0.0.0', [[CORE, 'Continia Core', '27.4.0.442535'], [LIB, 'Library', '1.0.0']], '27.0.0.0'),
            app('Other', '27.0.0.0', [[CORE, 'Continia Core', '27.0.0.0']]),
        ]);
        expect(groups.map(group => [group.name, group.versions])).toEqual([
            ['Application', ['27.0.0.0', '26.0.0.0']],
            ['Continia Core', ['27.4.0.442535', '27.0.0.0']],
        ]);
        expect(groups[1]?.references.map(each => [each.appName, each.version])).toEqual([
            ['Sales', '27.0.0.0'],
            ['Tests', '27.4.0.442535'],
            ['Other', '27.0.0.0'],
        ]);
        expect(groups[1]?.appId).toBe(CORE);
    });

    it('has nothing to do for one app or matching versions', () => {
        expect(consolidationGroups([app('Sales', '27.0.0.0', [[CORE, 'Continia Core', '27.0.0.0']])])).toEqual([]);
        expect(consolidationGroups([app('A', '27.0.0.0', []), app('B', '27.0.0.0', [])])).toEqual([]);
    });
});
