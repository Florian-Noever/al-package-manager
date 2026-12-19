import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';

import { Layout } from '@shared/dto';
import { ExtensionMessageType } from '@shared/messages';
import App from '../../webview/App.vue';
import { STORE, createStore } from '../../webview/store';
import { postedMessages } from './support/setup';
import { HOST_STATE, details, packageRow } from './fixtures';

import type { ExtensionMessage } from '@shared/messages';

const CORE = '4b915d7e-c02a-435f-85ab-649086c1e002';
const BASE = '437dbf0e-84ff-417a-965d-ed2bb9650972';

function deliver(message: ExtensionMessage): void {
    window.dispatchEvent(new MessageEvent('message', { data: message }));
}

function mountApp(layout = Layout.wide) {
    const store = createStore(layout);
    const wrapper = mount(defineComponent({ render: () => h(App) }), { global: { provide: { [STORE as symbol]: store } } });
    const stop = store.start();
    return { store, wrapper, stop };
}

function lastSearch(): { requestId: number; request: { text: string; skip: number } } {
    const searches = postedMessages.filter(message => message.type === 'search');
    return searches[searches.length - 1] as unknown as { requestId: number; request: { text: string; skip: number } };
}

describe('the webview store', () => {
    it('says it is ready and searches once the host state arrives', async () => {
        const { stop } = mountApp();
        expect(postedMessages[0]).toEqual({ type: 'ready' });
        deliver({ type: ExtensionMessageType.state, payload: HOST_STATE });
        await flushPromises();
        expect(lastSearch().request).toMatchObject({ text: '', skip: 0, country: 'DE' });
        stop();
    });

    it('ignores results of an older search', () => {
        const { store, stop } = mountApp();
        deliver({ type: ExtensionMessageType.state, payload: HOST_STATE });
        const first = lastSearch().requestId;
        store.filters.text = 'continia';
        store.search();
        deliver({ type: ExtensionMessageType.searchResults, payload: { requestId: first, total: 1, skip: 0, rows: [packageRow('old')], publishers: [], partial: false } });
        expect(store.results.rows).toEqual([]);
        deliver({ type: ExtensionMessageType.searchResults, payload: { requestId: lastSearch().requestId, total: 1, skip: 0, rows: [packageRow('new')], publishers: [], partial: false } });
        expect(store.results.rows.map(row => row.key)).toEqual(['new']);
        stop();
    });

    it('searches again when a package source finishes loading', async () => {
        const { stop } = mountApp();
        deliver({ type: ExtensionMessageType.state, payload: HOST_STATE });
        const before = postedMessages.filter(message => message.type === 'search').length;
        deliver({
            type: ExtensionMessageType.state,
            payload: { ...HOST_STATE, sources: HOST_STATE.sources.map(source => ({ ...source, status: 'ready' as const, packageCount: 15679 })) },
        });
        await flushPromises();
        expect(postedMessages.filter(message => message.type === 'search').length).toBe(before + 1);
        stop();
    });

    it('debounces typing into one search', async () => {
        vi.useFakeTimers();
        const { wrapper, stop } = mountApp();
        deliver({ type: ExtensionMessageType.state, payload: HOST_STATE });
        await flushPromises();
        const input = wrapper.find('input[type="search"]');
        await input.setValue('cont');
        await input.setValue('continia');
        vi.advanceTimersByTime(500);
        const texts = postedMessages.filter(message => message.type === 'search').map(message => (message.request as { text: string }).text);
        expect(texts).toEqual(['', 'continia']);
        stop();
    });

    it('shows details for the selected package and installs the chosen version', async () => {
        const { store, wrapper, stop } = mountApp();
        deliver({ type: ExtensionMessageType.state, payload: HOST_STATE });
        deliver({ type: ExtensionMessageType.searchResults, payload: { requestId: lastSearch().requestId, total: 1, skip: 0, rows: [packageRow('core')], publishers: [], partial: false } });
        await flushPromises();
        await wrapper.find('.package-row').trigger('click');
        expect(postedMessages.at(-1)).toEqual({ type: 'select', key: 'core' });
        deliver({ type: ExtensionMessageType.details, payload: details('other') });
        expect(store.details.value).toBeUndefined();
        deliver({ type: ExtensionMessageType.details, payload: details('core') });
        await flushPromises();
        expect(wrapper.find('.details h2').text()).toBe('Continia Core');
        await wrapper.findAll('.buttons .btn')[0]?.trigger('click');
        expect(postedMessages.filter(message => message.type === 'install').at(-1)).toMatchObject({
            type: 'install',
            key: 'core',
            packageId: 'ContiniaSoftware.ContiniaCore.symbols.4b915d7e-c02a-435f-85ab-649086c1e002',
            version: '29.2.0.290884',
            options: { includeDependencies: true, preferSource: true },
        });
        stop();
    });

    it('warns when the selected version needs a newer Business Central than the target app', async () => {
        const { store, wrapper, stop } = mountApp();
        deliver({ type: ExtensionMessageType.state, payload: HOST_STATE });
        store.select('core');
        const base = details('core');
        deliver({
            type: ExtensionMessageType.details,
            payload: {
                ...base,
                target: { apps: ['Sales Extension'], businessCentral: '27' },
                versions: base.versions?.map(version => (version.text.startsWith('29.') ? { ...version, requires: 'BC 29', tags: [...version.tags, 'needs BC 29'] } : version)),
                selectedVersion: '27.4.0.442535',
            },
        });
        await flushPromises();
        expect(wrapper.find('.notice.warn').exists()).toBe(false);
        expect(wrapper.find('#version').text()).toContain('needs BC 29');
        deliver({ type: ExtensionMessageType.details, payload: { ...store.details.value ?? base, selectedVersion: '29.2.0.290884' } });
        await flushPromises();
        expect(wrapper.find('.notice.warn').text()).toBe('Needs BC 29, but Sales Extension targets BC 27.');
        stop();
    });

    it('shows the AppSource listing of the selected app', async () => {
        const { store, wrapper, stop } = mountApp();
        deliver({ type: ExtensionMessageType.state, payload: HOST_STATE });
        store.select('core');
        deliver({ type: ExtensionMessageType.details, payload: details('core') });
        await flushPromises();
        expect(wrapper.find('.links.store').exists()).toBe(false);
        deliver({ type: ExtensionMessageType.listing, payload: { appId: CORE.toUpperCase(), listing: { url: 'https://appsource.microsoft.com/listing', version: '29.2.1.286565', helpUrl: 'https://docs.example/', supportUrl: undefined } } });
        await flushPromises();
        expect(wrapper.find('.links.store').text()).toContain('View on AppSource');
        expect(wrapper.find('.links.store').text()).toContain('Help');
        expect(wrapper.text()).toContain('On AppSource29.2.1.286565');
        await wrapper.find('.links.store .link').trigger('click');
        expect(postedMessages.at(-1)).toEqual({ type: 'openExternal', url: 'https://appsource.microsoft.com/listing' });
        stop();
    });

    it('asks the host for the icons of the rows on screen and shows them', async () => {
        vi.useFakeTimers();
        const { wrapper, stop } = mountApp();
        deliver({ type: ExtensionMessageType.state, payload: HOST_STATE });
        const rows = [{ ...packageRow('core'), appId: CORE, publisher: 'Continia Software' }, { ...packageRow('base'), appId: BASE.toUpperCase(), publisher: 'Microsoft' }, packageRow('no-guid')];
        deliver({ type: ExtensionMessageType.searchResults, payload: { requestId: lastSearch().requestId, total: rows.length, skip: 0, rows, publishers: [], partial: false } });
        await flushPromises();
        expect(postedMessages.some(message => message.type === 'icons')).toBe(false);
        vi.advanceTimersByTime(150);
        const requests = postedMessages.filter(message => message.type === 'icons');
        expect(requests).toEqual([{ type: 'icons', apps: [{ appId: CORE, publisher: 'Continia Software' }, { appId: BASE, publisher: 'Microsoft' }] }]);
        deliver({ type: ExtensionMessageType.icons, payload: { icons: { [CORE]: { url: 'https://cdn.example/core.png', tile: false }, [BASE]: { url: 'data:image/png;base64,AAAA', tile: true } } } });
        await flushPromises();
        const images = wrapper.findAll('.package-row img.package-icon');
        expect(images.map(image => image.attributes('src'))).toEqual(['https://cdn.example/core.png', 'data:image/png;base64,AAAA']);
        expect(images.map(image => image.classes('tile'))).toEqual([false, true]);
        expect(wrapper.findAll('.package-row .monogram')).toHaveLength(1);
        stop();
    });

    it('asks again after the host resets the icons', async () => {
        vi.useFakeTimers();
        const { wrapper, stop } = mountApp();
        deliver({ type: ExtensionMessageType.state, payload: HOST_STATE });
        const rows = [{ ...packageRow('core'), appId: CORE, publisher: 'Continia Software' }];
        deliver({ type: ExtensionMessageType.searchResults, payload: { requestId: lastSearch().requestId, total: 1, skip: 0, rows, publishers: [], partial: false } });
        await flushPromises();
        vi.advanceTimersByTime(150);
        deliver({ type: ExtensionMessageType.icons, payload: { icons: { [CORE]: { url: 'https://cdn.example/core.png', tile: false } } } });
        await flushPromises();
        expect(wrapper.find('.package-row img').exists()).toBe(true);
        deliver({ type: ExtensionMessageType.icons, payload: { icons: {}, reset: true } });
        await flushPromises();
        expect(wrapper.find('.package-row img').exists()).toBe(false);
        vi.advanceTimersByTime(150);
        expect(postedMessages.filter(message => message.type === 'icons')).toHaveLength(2);
        stop();
    });

    it('manages package sources from the gear button', async () => {
        const { store, wrapper, stop } = mountApp();
        deliver({ type: ExtensionMessageType.state, payload: HOST_STATE });
        await flushPromises();
        await wrapper.find('button[title="Package sources"]').trigger('click');
        expect(store.page.value).toBe('sources');
        const rows = wrapper.findAll('.source');
        expect(rows.map(each => each.find('strong').text())).toEqual(['AppSource Symbols', 'Old feed']);
        expect(rows[0]?.find('.status').text()).toBe('loading…');
        expect(rows[1]?.find('.status').text()).toBe('off');
        await rows[1]?.find('input[type="checkbox"]').trigger('change');
        expect(postedMessages.at(-1)).toEqual({ type: 'changeSource', list: 'public', index: 1, change: 'toggle' });
        await rows[0]?.find('button[title="Move down"]').trigger('click');
        expect(postedMessages.at(-1)).toEqual({ type: 'changeSource', list: 'public', index: 0, change: 'down' });
        expect(rows[0]?.find('button[title="Move up"]').attributes('disabled')).toBeDefined();
        await rows[0]?.findAll('.link').find(each => each.text() === 'Test')?.trigger('click');
        expect(postedMessages.at(-1)).toEqual({ type: 'testSource', sourceId: 'as' });
        deliver({ type: ExtensionMessageType.sourceTest, payload: { sourceId: 'as', state: 'signInRequired', message: 'Sign-in required' } });
        await flushPromises();
        expect(wrapper.findAll('.source')[0]?.find('.status').text()).toBe('Sign-in required');
        await wrapper.find('button[title="Back to the packages"]').trigger('click');
        expect(store.page.value).toBe('packages');
        stop();
    });

    it('aligns a dependency that the apps reference at different versions', async () => {
        const { store, wrapper, stop } = mountApp();
        deliver({ type: ExtensionMessageType.state, payload: { ...HOST_STATE, counts: { ...HOST_STATE.counts, consolidate: 1 } } });
        deliver({
            type: ExtensionMessageType.consolidate,
            payload: { rows: [{
                key: CORE,
                kind: 'dependency',
                appId: CORE,
                name: 'Continia Core',
                publisher: 'Continia Software',
                references: [{ appKey: 'a', appName: 'Sales', version: '27.0.0.0' }, { appKey: 'b', appName: 'Tests', version: '27.4.0.442535' }],
                versions: ['27.4.0.442535', '27.0.0.0'],
            }] },
        });
        await flushPromises();
        const tab = wrapper.findAll('.tab').find(each => each.text().startsWith('Consolidate'));
        expect(tab?.text()).toBe('Consolidate 1');
        await tab?.trigger('click');
        expect(store.tab.value).toBe('consolidate');
        expect(wrapper.findAll('.references .version.behind').map(each => each.text())).toEqual(['27.0.0.0']);
        await wrapper.find('.align .btn').trigger('click');
        expect(postedMessages.at(-1)).toEqual({ type: 'align', key: CORE, version: '27.4.0.442535' });
        await wrapper.find('.align select').setValue('27.0.0.0');
        await wrapper.find('.align .btn').trigger('click');
        expect(postedMessages.at(-1)).toEqual({ type: 'align', key: CORE, version: '27.0.0.0' });
        stop();
    });

    it('switches tabs when the host navigates', async () => {
        const { store, wrapper, stop } = mountApp();
        deliver({ type: ExtensionMessageType.state, payload: HOST_STATE });
        deliver({ type: ExtensionMessageType.missing, payload: { rows: [{ key: 'a', appId: 'a', name: 'Continia Banking', publisher: 'Continia Software', minVersion: '29.0.0.0', requiredBy: ['Sales'], apps: ['Sales'], installedVersion: undefined }] } });
        deliver({ type: ExtensionMessageType.navigate, payload: { tab: 'missing' } });
        await flushPromises();
        expect(store.tab.value).toBe('missing');
        expect(wrapper.text()).toContain('Continia Banking');
        await wrapper.find('.toolbar .btn').trigger('click');
        expect(postedMessages.at(-1)).toEqual({ type: 'restore' });
        stop();
    });
});
