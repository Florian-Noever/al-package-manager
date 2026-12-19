import { describe, expect, it } from 'vitest';

import { changeSourceSetting, sourceSettings } from '../../extension/sources/sourceEditor';
import { setConfiguration, workspace } from '../__mocks__/vscode';

import type { NuGetSource } from '../../extension/feeds/nugetSource';
import type { SourceRegistry } from '../../extension/sources/sourceRegistry';

const A = { name: 'A', url: 'https://a.example/index.json' };
const B = { name: 'B', url: 'https://b.example/index.json', enabled: false };
const C = { name: 'C', url: 'https://c.example/index.json', patterns: ['Contoso.*'] };

function registryWith(urls: readonly string[]): SourceRegistry {
    const sources = urls.map((url, index) => ({ id: `id${index}`, descriptor: { url } }) as unknown as NuGetSource);
    return { all: () => sources } as unknown as SourceRegistry;
}

const publicFeeds = (): unknown => workspace.getConfiguration('alpm').get('feeds.public');

describe('sourceSettings', () => {
    it('lists configured sources, off ones too, with the source each one became', () => {
        setConfiguration({ 'alpm.feeds.public': [A, B, C] });
        const rows = sourceSettings(registryWith([`${A.url}/`, C.url]));
        expect(rows.map(each => [each.name, each.enabled, each.sourceId, each.patterns])).toEqual([
            ['A', true, 'id0', []],
            ['B', false, undefined, []],
            ['C', true, 'id1', ['Contoso.*']],
        ]);
        expect(rows.every(each => each.list === 'public' && !each.inWorkspace)).toBe(true);
    });
});

describe('changeSourceSetting', () => {
    it('turns a source on and off in the settings it came from', async () => {
        setConfiguration({ 'alpm.feeds.public': [A, B] });
        await changeSourceSetting('public', 1, 'toggle');
        expect(publicFeeds()).toEqual([A, { ...B, enabled: true }]);
        await changeSourceSetting('public', 0, 'toggle');
        expect(publicFeeds()).toEqual([{ ...A, enabled: false }, { ...B, enabled: true }]);
    });

    it('moves sources and ignores moves past either end', async () => {
        setConfiguration({ 'alpm.feeds.public': [A, B, C] }, 'workspace');
        await changeSourceSetting('public', 2, 'up');
        expect(publicFeeds()).toEqual([A, C, B]);
        await changeSourceSetting('public', 0, 'up');
        await changeSourceSetting('public', 2, 'down');
        expect(publicFeeds()).toEqual([A, C, B]);
    });
});
