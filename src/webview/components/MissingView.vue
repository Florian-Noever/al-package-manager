<template>
    <div class="list-view">
        <div class="toolbar">
            <span class="muted">{{ rows.length === 0 ? 'Nothing is missing' : `${rows.length} dependenc${rows.length === 1 ? 'y is' : 'ies are'} not in the package cache` }}</span>
            <span class="spacer" />
            <button type="button" class="btn" :disabled="rows.length === 0 || store.busy.value" @click="store.restore()">
                <SvgIcon :icon="Icon.cloudDownload" />Restore all
            </button>
        </div>
        <VirtualList
            v-if="rows.length > 0"
            :items="rows"
            :row-height="60"
            :selected-key="store.selectedKey.value"
            label="Missing dependencies"
            @select="row => store.select(row.key)"
        >
            <template #default="{ item }">
                <div class="row" :class="{ selected: item.key === store.selectedKey.value }" role="option" :aria-selected="item.key === store.selectedKey.value" @click="store.select(item.key)">
                    <PackageIcon :title="item.name" :publisher="item.publisher" :app-id="item.appId" />
                    <div class="text">
                        <div class="line">
                            <span class="title ellipsis">{{ item.name }}</span>
                            <span class="muted ellipsis">{{ item.publisher ? `by ${item.publisher}` : '' }}</span>
                        </div>
                        <div class="line muted small">
                            <span class="ellipsis" :title="item.requiredBy.join(', ')">required by {{ item.requiredBy.join(', ') }}</span>
                        </div>
                    </div>
                    <div class="side">
                        <span class="version">≥ {{ item.minVersion }}</span>
                        <span class="badges">
                            <span v-if="item.installedVersion" class="badge warn" :title="`The cache has ${item.installedVersion}, which is too old`">has {{ item.installedVersion }}</span>
                            <span v-else class="badge bad">missing</span>
                        </span>
                    </div>
                    <div class="row-actions visible">
                        <button type="button" class="icon-btn" title="Download" :disabled="store.busy.value" @click.stop="store.restore([item.appId])"><SvgIcon :icon="Icon.cloudDownload" /></button>
                    </div>
                </div>
            </template>
        </VirtualList>
        <div v-else class="empty">
            <SvgIcon :icon="Icon.check" /><br>
            Every dependency of {{ scopeLabel }} is in the package cache.
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

import { Icon } from '../icons';
import { useStore } from '../store';
import PackageIcon from './PackageIcon.vue';
import SvgIcon from './SvgIcon.vue';
import VirtualList from './VirtualList.vue';

const store = useStore();
const rows = computed(() => store.missing.value);
const scopeLabel = computed(() => {
    const host = store.host.value;
    const target = host?.apps.find(app => app.key === host.targetAppKey) ?? host?.apps.find(app => app.key === host.activeAppKey);
    return target?.name ?? 'the apps';
});
</script>
