<template>
    <div class="list-view">
        <div class="toolbar">
            <span class="muted">{{ rows.length === 0 ? 'Every app references the same versions' : `${rows.length} ${rows.length === 1 ? 'package is' : 'packages are'} referenced at different versions` }}</span>
        </div>
        <ul v-if="rows.length > 0" class="groups">
            <li v-for="row in rows" :key="row.key" class="group" :class="{ selected: row.appId !== undefined && row.appId === store.selectedKey.value }">
                <PackageIcon :title="row.name" :publisher="row.publisher" :app-id="row.appId" />
                <div class="text">
                    <div class="line">
                        <button v-if="row.appId" type="button" class="link title" @click="row.appId && store.select(row.appId)">{{ row.name }}</button>
                        <span v-else class="title">{{ row.name }}</span>
                        <span class="muted">{{ row.kind === 'dependency' ? `by ${row.publisher}` : `the "${row.kind}" property` }}</span>
                    </div>
                    <ul class="references">
                        <li v-for="reference in row.references" :key="reference.appKey">
                            <span class="ellipsis">{{ reference.appName }}</span>
                            <span class="version" :class="{ behind: reference.version !== chosen(row) }">{{ reference.version }}</span>
                        </li>
                    </ul>
                </div>
                <div class="align">
                    <label class="sr-only" :for="`align-${row.key}`">Version for {{ row.name }}</label>
                    <select :id="`align-${row.key}`" :value="chosen(row)" @change="choose(row.key, $event)">
                        <option v-for="version in row.versions" :key="version" :value="version">{{ version }}</option>
                    </select>
                    <button type="button" class="btn" :disabled="store.busy.value" @click="store.align(row.key, chosen(row))">Align</button>
                </div>
            </li>
        </ul>
        <div v-else class="empty">
            <SvgIcon :icon="Icon.check" /><br>
            The apps in this workspace agree on every version.
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue';

import { Icon } from '../icons';
import { useStore } from '../store';
import PackageIcon from './PackageIcon.vue';
import SvgIcon from './SvgIcon.vue';

import type { ConsolidateRowDto } from '@shared/dto';

const store = useStore();
const rows = computed(() => store.consolidate.value);
const choices = reactive(new Map<string, string>());

function chosen(row: ConsolidateRowDto): string {
    const choice = choices.get(row.key);
    return choice && row.versions.includes(choice) ? choice : row.versions[0] ?? '';
}

function choose(key: string, event: Event): void {
    choices.set(key, (event.target as HTMLSelectElement).value);
}
</script>

<style scoped>
.groups {
    list-style: none;
    margin: 0;
    padding: 0 var(--pad);
    overflow-y: auto;
}

.group {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 0;
    border-bottom: 1px solid var(--border);
}

.text {
    flex: 1;
    min-width: 0;
}

.line {
    display: flex;
    gap: 8px;
    align-items: baseline;
}

.title {
    font-weight: 600;
}

.references {
    list-style: none;
    margin: 4px 0 0;
    padding: 0;
    display: grid;
    grid-template-columns: minmax(0, max-content) max-content;
    column-gap: 16px;
    font-size: 12px;
}

.references li {
    display: contents;
}

.version {
    font-family: var(--vscode-editor-font-family);
}

.version.behind {
    color: var(--warn);
}

.align {
    display: flex;
    gap: 6px;
    align-items: center;
    flex: none;
}
</style>
