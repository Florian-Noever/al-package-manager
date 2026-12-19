<template>
    <div class="sources">
        <div class="toolbar">
            <button type="button" class="icon-btn" title="Back to the packages" @click="store.page.value = 'packages'">
                <SvgIcon :icon="Icon.arrowLeft" />
            </button>
            <h2>Package sources</h2>
            <span class="spacer" />
            <button type="button" class="btn" @click="store.addSource()"><SvgIcon :icon="Icon.add" />Add source</button>
            <button type="button" class="btn secondary" @click="store.manageSources()">Open settings</button>
        </div>
        <div class="groups">
            <section v-for="group in groups" :key="group.title" class="group">
                <h3>{{ group.title }}</h3>
                <p class="muted small">{{ group.hint }}</p>
                <p v-if="group.rows.length === 0" class="muted">None.</p>
                <ul>
                    <li v-for="row in group.rows" :key="row.key" class="source" :class="{ off: !row.enabled }">
                        <input
                            v-if="row.setting"
                            type="checkbox"
                            :checked="row.enabled"
                            :title="row.enabled ? 'Turn this source off' : 'Turn this source on'"
                            :aria-label="`Use ${row.name}`"
                            @change="row.setting && store.changeSource(row.setting.list, row.setting.index, SourceChange.toggle)"
                        >
                        <div class="text">
                            <div class="line">
                                <strong class="ellipsis">{{ row.name }}</strong>
                                <span v-if="row.status" class="status" :class="row.status.tone">{{ row.status.text }}</span>
                            </div>
                            <div class="muted small ellipsis mono" :title="row.url">{{ row.url }}</div>
                            <div v-if="row.details" class="muted small">{{ row.details }}</div>
                        </div>
                        <div class="actions">
                            <template v-if="row.setting">
                                <button type="button" class="icon-btn" title="Move up" :disabled="row.setting.index === 0" @click="store.changeSource(row.setting.list, row.setting.index, SourceChange.up)">
                                    <SvgIcon :icon="Icon.arrowUp" />
                                </button>
                                <button type="button" class="icon-btn" title="Move down" :disabled="row.last" @click="store.changeSource(row.setting.list, row.setting.index, SourceChange.down)">
                                    <SvgIcon :icon="Icon.arrowDown" />
                                </button>
                            </template>
                            <template v-if="row.sourceId">
                                <button v-if="row.authentication" type="button" class="link" @click="store.signIn(row.sourceId)">Sign in</button>
                                <button v-if="row.authentication" type="button" class="link" @click="store.signOut(row.sourceId)">Sign out</button>
                                <button type="button" class="link" @click="store.testSource(row.sourceId)">Test</button>
                            </template>
                            <button v-if="row.setting" type="button" class="icon-btn" title="Remove" @click="store.changeSource(row.setting.list, row.setting.index, SourceChange.remove)">
                                <SvgIcon :icon="Icon.trash" />
                            </button>
                        </div>
                    </li>
                </ul>
            </section>
            <p class="muted small">
                Sources higher in a list are asked first. <button type="button" class="link" @click="store.resetSources()">Reset the public sources to Microsoft's</button>
            </p>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

import { SourceChange, SourceList, SourceStatus, SourceTestState } from '@shared/dto';
import { Icon } from '../icons';
import { useStore } from '../store';
import SvgIcon from './SvgIcon.vue';

import type { SourceDto, SourceSettingDto } from '@shared/dto';

interface Row {
    readonly key: string;
    readonly name: string;
    readonly url: string;
    readonly enabled: boolean;
    readonly authentication: string | undefined;
    readonly details: string;
    readonly sourceId: string | undefined;
    readonly setting: SourceSettingDto | undefined;
    readonly last: boolean;
    readonly status: { readonly text: string; readonly tone: string } | undefined;
}

const AUTHENTICATION: Readonly<Record<string, string>> = {
    basic: 'user name and token',
    browser: 'browser sign-in',
    microsoft: 'Microsoft account',
    github: 'GitHub account',
};

const store = useStore();

const groups = computed(() => {
    const host = store.host.value;
    const settings = host?.sourceSettings ?? [];
    const sources = host?.sources ?? [];
    const fromSettings = (list: SourceList): Row[] => {
        const entries = settings.filter(each => each.list === list);
        return entries.map((setting, position) => toRow({
            key: `${list}:${setting.index}`,
            name: setting.name,
            url: setting.url,
            enabled: setting.enabled,
            authentication: setting.authentication,
            patterns: setting.patterns,
            sourceId: setting.sourceId,
            setting,
            last: position === entries.length - 1,
            scope: setting.inWorkspace ? 'workspace settings' : 'user settings',
        }, sources));
    };
    const fromRegistry = (kind: SourceDto['kind'], scope: string): Row[] => sources.filter(each => each.kind === kind).map(source => toRow({
        key: source.id,
        name: source.name,
        url: source.url,
        enabled: true,
        authentication: source.authentication,
        patterns: [],
        sourceId: source.id,
        setting: undefined,
        last: true,
        scope,
    }, sources));
    return [
        { title: 'Private', hint: 'Sources that need sign-in (alpm.feeds.private).', rows: fromSettings(SourceList.private) },
        { title: 'Public', hint: 'Sources anyone can read (alpm.feeds.public).', rows: fromSettings(SourceList.public) },
        { title: 'From AL-Go', hint: 'The trustedNuGetFeeds of the AL-Go settings in this workspace.', rows: fromRegistry('alGo', 'AL-Go settings') },
        { title: 'From the AL Language extension', hint: 'The feeds in al.nugetFeeds.', rows: fromRegistry('al', 'al.nugetFeeds') },
    ].filter(group => group.rows.length > 0 || group.title === 'Private' || group.title === 'Public');
});

function toRow(entry: {
    key: string; name: string; url: string; enabled: boolean; authentication: string | undefined; patterns: readonly string[];
    sourceId: string | undefined; setting: SourceSettingDto | undefined; last: boolean; scope: string;
}, sources: readonly SourceDto[]): Row {
    const details = [
        entry.authentication ? `signs in with ${AUTHENTICATION[entry.authentication] ?? entry.authentication}` : 'no sign-in',
        entry.patterns.length > 0 ? `only ${entry.patterns.join(', ')}` : '',
        entry.scope,
    ].filter(Boolean).join(' · ');
    return {
        key: entry.key,
        name: entry.name,
        url: entry.url,
        enabled: entry.enabled,
        authentication: entry.authentication,
        details,
        sourceId: entry.sourceId,
        setting: entry.setting,
        last: entry.last,
        status: statusOf(entry.enabled, entry.sourceId, sources),
    };
}

function statusOf(enabled: boolean, sourceId: string | undefined, sources: readonly SourceDto[]): Row['status'] {
    if (!enabled) {
        return { text: 'off', tone: 'muted' };
    }
    const test = sourceId ? store.sourceTests.get(sourceId) : undefined;
    if (test) {
        const tone = test.state === SourceTestState.ok ? 'ok' : test.state === SourceTestState.testing ? 'muted' : 'bad';
        return { text: test.message, tone };
    }
    const source = sources.find(each => each.id === sourceId);
    if (!source) {
        return undefined;
    }
    switch (source.status) {
        case SourceStatus.ready:
            return { text: `${(source.packageCount ?? 0).toLocaleString()} packages`, tone: 'ok' };
        case SourceStatus.loading:
            return { text: 'loading…', tone: 'muted' };
        case SourceStatus.signInRequired:
            return { text: 'sign-in required', tone: 'warn' };
        case SourceStatus.error:
            return { text: source.message ?? 'failed', tone: 'bad' };
        default:
            return undefined;
    }
}
</script>

<style scoped>
.sources {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
}

.toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px var(--pad);
    border-bottom: 1px solid var(--border);
}

.toolbar .spacer {
    flex: 1;
}

.toolbar h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
}

.groups {
    overflow-y: auto;
    padding: 4px var(--pad) 24px;
}

.group h3 {
    margin: 16px 0 2px;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
}

.group p {
    margin: 0 0 6px;
}

ul {
    list-style: none;
    margin: 0;
    padding: 0;
}

.source {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 6px;
    border-bottom: 1px solid var(--border);
}

.source.off .text {
    opacity: 0.6;
}

.text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.line {
    display: flex;
    align-items: baseline;
    gap: 8px;
}

.status {
    font-size: 11px;
    white-space: nowrap;
}

.status.ok {
    color: var(--ok);
}

.status.warn {
    color: var(--warn);
}

.status.bad {
    color: var(--bad);
}

.status.muted,
.small {
    color: var(--muted);
}

.small {
    font-size: 11px;
}

.actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
}
</style>
