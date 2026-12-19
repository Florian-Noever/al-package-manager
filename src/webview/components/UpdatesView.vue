<template>
    <div class="list-view">
        <div class="toolbar">
            <button type="button" class="btn secondary" :disabled="checking" @click="store.checkUpdates()">
                <SvgIcon :icon="checking ? Icon.loading : Icon.refresh" :spin="checking" />{{ checking ? 'Checking…' : 'Check for updates' }}
            </button>
            <label class="check" title="Also raise the minimum versions in app.json"><input v-model="raise" type="checkbox">Raise app.json versions</label>
            <span class="spacer" />
            <button type="button" class="btn" :disabled="selected.size === 0 || store.busy.value" @click="update">
                Update {{ selected.size > 0 ? selected.size : '' }}
            </button>
        </div>
        <div v-if="rows.length > 0" class="select-all muted">
            <label class="check"><input type="checkbox" :checked="selected.size === rows.length" @change="toggleAll">Select all</label>
        </div>
        <VirtualList
            v-if="rows.length > 0"
            :items="rows"
            :row-height="52"
            :selected-key="store.selectedKey.value"
            label="Available updates"
            @select="row => store.select(row.key)"
        >
            <template #default="{ item }">
                <div class="row" :class="{ selected: item.key === store.selectedKey.value }" role="option" :aria-selected="item.key === store.selectedKey.value" @click="store.select(item.key)">
                    <input type="checkbox" :checked="selected.has(item.key)" :aria-label="`Update ${item.name}`" @click.stop @change="toggle(item.key)">
                    <PackageIcon :title="item.name" :publisher="item.publisher" :app-id="item.appId" :size="28" />
                    <div class="text">
                        <div class="line">
                            <span class="title ellipsis">{{ item.name }}</span>
                            <span class="muted ellipsis">by {{ item.publisher }}</span>
                        </div>
                        <div class="line muted small">{{ item.packageId }}</div>
                    </div>
                    <div class="side">
                        <span class="version">{{ item.currentVersion }} → <strong>{{ item.availableVersion }}</strong></span>
                        <span v-if="item.referenced" class="badge outline">app.json</span>
                    </div>
                </div>
            </template>
        </VirtualList>
        <div v-else class="empty">
            <template v-if="checking">Checking the package sources for newer versions…</template>
            <template v-else-if="store.updatesChecked.value">Everything is up to date within the version policy (same major version by default).</template>
            <template v-else>Check the package sources for newer versions of the installed packages.</template>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';

import { Icon } from '../icons';
import { useStore } from '../store';
import PackageIcon from './PackageIcon.vue';
import SvgIcon from './SvgIcon.vue';
import VirtualList from './VirtualList.vue';

const store = useStore();
const rows = computed(() => store.updates.value);
const checking = computed(() => store.host.value?.checkingUpdates ?? false);
const selected = ref(new Set<string>());
const raise = ref(false);

watch(rows, (current) => {
    const keys = new Set(current.map(row => row.key));
    selected.value = new Set([...selected.value].filter(key => keys.has(key)));
    if (selected.value.size === 0) {
        selected.value = new Set(current.map(row => row.key));
    }
}, { immediate: true });

function toggle(key: string): void {
    const next = new Set(selected.value);
    if (!next.delete(key)) {
        next.add(key);
    }
    selected.value = next;
}

function toggleAll(): void {
    selected.value = selected.value.size === rows.value.length ? new Set() : new Set(rows.value.map(row => row.key));
}

function update(): void {
    store.update([...selected.value], raise.value);
}

onMounted(() => {
    if (!store.updatesChecked.value && !checking.value) {
        store.checkUpdates();
    }
});
</script>

<style scoped>
.select-all {
    padding: 4px var(--pad);
    font-size: 12px;
    border-bottom: 1px solid var(--border);
}
</style>
