<template>
    <div class="list-view">
        <div class="toolbar">
            <span class="muted">{{ rows.length }} package{{ rows.length === 1 ? '' : 's' }} in the package cache</span>
            <span class="spacer" />
            <button v-if="duplicates > 0" type="button" class="btn secondary" title="Keep only the newest version of each app" @click="removeDuplicates">
                Remove {{ duplicates }} older version{{ duplicates === 1 ? '' : 's' }}
            </button>
        </div>
        <VirtualList
            v-if="rows.length > 0"
            :items="rows"
            :row-height="56"
            :selected-key="selectedRowKey"
            label="Installed packages"
            @select="row => open(row)"
        >
            <template #default="{ item }">
                <div class="row" :class="{ selected: item.key === selectedRowKey }" role="option" :aria-selected="item.key === selectedRowKey" @click="open(item)">
                    <PackageIcon :title="item.name" :publisher="item.publisher" :app-id="item.appId" />
                    <div class="text">
                        <div class="line">
                            <span class="title ellipsis">{{ item.name }}</span>
                            <span class="muted ellipsis">by {{ item.publisher || 'unknown' }}</span>
                        </div>
                        <div class="line muted small">
                            <span class="ellipsis" :title="item.fileName">{{ item.cacheFolder ? `${item.cacheFolder} · ` : '' }}{{ item.fileName }}</span>
                        </div>
                    </div>
                    <div class="side">
                        <span class="version">{{ item.version }}</span>
                        <span class="badges">
                            <span v-if="item.updateVersion" class="badge outline" :title="`Update available: ${item.updateVersion}`"><SvgIcon :icon="Icon.arrowUp" />{{ item.updateVersion }}</span>
                            <span v-if="item.hasSource" class="badge outline" title="Contains the AL source">source</span>
                            <span v-if="item.format === 'runtime'" class="badge warn" title="Runtime package: its manifest cannot be read">runtime</span>
                            <span v-if="item.duplicate" class="badge warn" title="Another version of this app is in the same folder">duplicate</span>
                            <span v-else-if="item.unused" class="badge outline" title="No app in scope needs it">unused</span>
                        </span>
                    </div>
                    <div class="row-actions">
                        <button type="button" class="icon-btn" title="Reveal in file explorer" @click.stop="store.reveal(item.key)"><SvgIcon :icon="Icon.folderOpened" /></button>
                        <button type="button" class="icon-btn" title="Remove from the package cache" @click.stop="store.remove([item.key])"><SvgIcon :icon="Icon.trash" /></button>
                    </div>
                </div>
            </template>
        </VirtualList>
        <div v-else class="empty">
            <template v-if="(store.host.value?.apps.length ?? 0) === 0">No app.json was found in the workspace.<br>Open a folder with an AL app, or raise alpm.appJson.searchDepth.</template>
            <template v-else>The package cache is empty. Restore the missing dependencies or download packages from Browse.</template>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';

import { Icon } from '../icons';
import { useStore } from '../store';
import PackageIcon from './PackageIcon.vue';
import SvgIcon from './SvgIcon.vue';
import VirtualList from './VirtualList.vue';

import type { InstalledRowDto } from '@shared/dto';

const store = useStore();
const rows = computed(() => store.installed.value);
const selectedRowKey = ref<string>();
const duplicates = computed(() => {
    const groups = new Map<string, number>();
    for (const row of rows.value.filter(each => each.duplicate)) {
        groups.set(`${row.cacheFolder}|${row.appId}`, (groups.get(`${row.cacheFolder}|${row.appId}`) ?? 0) + 1);
    }
    return [...groups.values()].reduce((sum, count) => sum + count - 1, 0);
});

function open(row: InstalledRowDto): void {
    selectedRowKey.value = row.key;
    if (row.packageKey) {
        store.select(row.packageKey);
    }
}

function removeDuplicates(): void {
    const newest = new Map<string, InstalledRowDto>();
    for (const row of rows.value.filter(each => each.duplicate)) {
        const key = `${row.cacheFolder}|${row.appId}`;
        const current = newest.get(key);
        if (!current || compare(row.version, current.version) > 0) {
            newest.set(key, row);
        }
    }
    const keep = new Set([...newest.values()].map(row => row.key));
    store.remove(rows.value.filter(row => row.duplicate && !keep.has(row.key)).map(row => row.key));
}

function compare(a: string, b: string): number {
    const left = a.split('.').map(Number);
    const right = b.split('.').map(Number);
    for (let index = 0; index < 4; index++) {
        const difference = (left[index] ?? 0) - (right[index] ?? 0);
        if (difference !== 0) {
            return difference;
        }
    }
    return 0;
}
</script>
