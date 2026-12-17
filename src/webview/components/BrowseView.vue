<template>
    <div class="browse">
        <div class="toolbar">
            <label class="search">
                <SvgIcon :icon="Icon.search" />
                <span class="sr-only">Search packages</span>
                <input
                    ref="input"
                    v-model="filters.text"
                    type="search"
                    placeholder="Search by name, publisher or app ID…"
                    @input="store.searchSoon()"
                    @keydown.esc="clear"
                >
            </label>
            <select v-model="filters.sourceId" title="Package source" @change="store.search()">
                <option value="">All sources</option>
                <option v-for="source in browseSources" :key="source.id" :value="source.id">{{ source.name }}</option>
            </select>
        </div>
        <div class="filters">
            <select :value="filters.publishers[0] ?? ''" title="Publisher" @change="onPublisher">
                <option value="">Any publisher</option>
                <option v-for="publisher in store.results.publishers" :key="publisher.name" :value="publisher.name">{{ publisher.name }} ({{ publisher.count }})</option>
            </select>
            <select v-model="filters.country" title="Country/region of Microsoft packages" @change="store.search()">
                <option value="">All countries</option>
                <option v-for="country in store.host.value?.countries ?? []" :key="country" :value="country">{{ country }}</option>
            </select>
            <select v-model="filters.sort" title="Sort" @change="store.search()">
                <option value="relevance">Relevance</option>
                <option value="name">Name</option>
                <option value="publisher">Publisher</option>
            </select>
            <label class="check"><input v-model="filters.hideTests" type="checkbox" @change="store.search()">Hide test libraries</label>
            <label class="check"><input v-model="filters.hideInstalled" type="checkbox" @change="store.search()">Hide installed</label>
        </div>
        <div class="status muted" role="status">
            <span>{{ summary }}</span>
            <span v-for="source in loadingSources" :key="source.id" class="loading">
                <SvgIcon :icon="Icon.loading" spin /> {{ source.name }}{{ source.packageCount ? ` ${formatCount(source.packageCount)}` : '' }}
            </span>
            <span v-for="source in problemSources" :key="source.id" class="problem" :title="source.message">
                <SvgIcon :icon="Icon.warning" /> {{ source.name }}
                <button v-if="source.status === SourceStatus.signInRequired" type="button" class="link" @click="store.signIn(source.id)">Sign in</button>
            </span>
        </div>
        <VirtualList
            v-if="store.results.rows.length > 0"
            :items="store.results.rows"
            :row-height="58"
            :selected-key="store.selectedKey.value"
            label="Packages"
            @select="row => store.select(row.key)"
            @end-reached="store.loadMore()"
        >
            <template #default="{ item }">
                <PackageRow :row="item" :selected="item.key === store.selectedKey.value" @select="store.select(item.key)" />
            </template>
        </VirtualList>
        <div v-else class="empty">
            <template v-if="store.results.loading || loadingSources.length > 0">Loading packages…</template>
            <template v-else-if="filters.text">No package matches “{{ filters.text }}”.</template>
            <template v-else>No packages. Check the package sources in the settings.</template>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from 'vue';

import { SourceStatus } from '@shared/dto';
import { formatCount } from '../format';
import { Icon } from '../icons';
import { useStore } from '../store';
import PackageRow from './PackageRow.vue';
import SvgIcon from './SvgIcon.vue';
import VirtualList from './VirtualList.vue';

const store = useStore();
const filters = store.filters;
const input = useTemplateRef<HTMLInputElement>('input');

const browseSources = computed(() => store.host.value?.sources.filter(source => source.browse) ?? []);
const loadingSources = computed(() => browseSources.value.filter(source => source.status === SourceStatus.loading));
const problemSources = computed(() => browseSources.value.filter(source => source.status === SourceStatus.error || source.status === SourceStatus.signInRequired));
const summary = computed(() => {
    const total = store.results.total;
    return `${formatCount(total)} package${total === 1 ? '' : 's'}`;
});

function onPublisher(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    filters.publishers = value ? [value] : [];
    store.search();
}

function clear(): void {
    filters.text = '';
    store.search();
}

onMounted(() => {
    input.value?.focus();
});
</script>

<style scoped>
.browse {
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex: 1;
}

.toolbar,
.filters {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 8px var(--pad) 0;
    align-items: center;
}

.search {
    flex: 1 1 220px;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 6px;
    background: var(--vscode-input-background);
    border: 1px solid var(--vscode-input-border, transparent);
    border-radius: 2px;
}

.search:focus-within {
    outline: 1px solid var(--vscode-focusBorder);
    outline-offset: -1px;
}

.search input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    outline: none;
}

.filters select {
    max-width: 220px;
}

.status {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    padding: 6px var(--pad);
    font-size: 12px;
    border-bottom: 1px solid var(--border);
}

.loading,
.problem {
    display: inline-flex;
    align-items: center;
    gap: 4px;
}

.problem {
    color: var(--warn);
}
</style>
