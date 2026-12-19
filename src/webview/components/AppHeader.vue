<template>
    <header class="app-header">
        <nav class="tabs" role="tablist" aria-label="Package manager views">
            <button
                v-for="each in tabs"
                :key="each.id"
                type="button"
                role="tab"
                class="tab"
                :class="{ active: store.tab.value === each.id }"
                :aria-selected="store.tab.value === each.id"
                @click="store.tab.value = each.id"
            >
                {{ each.label }}
                <span v-if="each.count !== undefined && each.count > 0" class="badge" :class="{ warn: each.id === Tab.missing }">{{ each.count }}</span>
            </button>
        </nav>
        <div class="actions">
            <label class="target">
                <span class="sr-only">Apps</span>
                <select :value="host?.targetAppKey ?? ''" title="Which app.json the package manager works on" @change="onTarget">
                    <option value="">{{ autoLabel }}</option>
                    <option v-if="(host?.apps.length ?? 0) > 1" value="*">All apps ({{ host?.apps.length }})</option>
                    <option v-for="app in host?.apps ?? []" :key="app.key" :value="app.key">{{ app.name }}{{ app.missingCount ? ` · ${app.missingCount} missing` : '' }}</option>
                </select>
            </label>
            <button type="button" class="icon-btn" title="Refresh package lists and workspace" @click="store.refresh()">
                <SvgIcon :icon="Icon.refresh" :spin="host?.scanning" />
            </button>
            <button
                type="button"
                class="icon-btn"
                :class="{ active: store.page.value === 'sources' }"
                title="Package sources"
                :aria-pressed="store.page.value === 'sources'"
                @click="store.page.value = store.page.value === 'sources' ? 'packages' : 'sources'"
            >
                <SvgIcon :icon="Icon.settingsGear" />
            </button>
            <button v-if="store.layout === Layout.compact" type="button" class="icon-btn" title="Open in editor" @click="store.openInEditor()">
                <SvgIcon :icon="Icon.linkExternal" />
            </button>
        </div>
    </header>
</template>

<script setup lang="ts">
import { computed } from 'vue';

import { Layout, Tab } from '@shared/dto';
import { Icon } from '../icons';
import { useStore } from '../store';
import SvgIcon from './SvgIcon.vue';

const store = useStore();
const host = computed(() => store.host.value);

const tabs = computed(() => [
    { id: Tab.browse, label: 'Browse', count: undefined },
    { id: Tab.installed, label: 'Installed', count: host.value?.counts.installed },
    { id: Tab.missing, label: 'Missing', count: host.value?.counts.missing },
    { id: Tab.updates, label: 'Updates', count: host.value?.counts.updates },
    ...((host.value?.apps.length ?? 0) > 1 || (host.value?.counts.consolidate ?? 0) > 0
        ? [{ id: Tab.consolidate, label: 'Consolidate', count: host.value?.counts.consolidate }]
        : []),
]);

const autoLabel = computed(() => {
    const active = host.value?.apps.find(app => app.key === host.value?.activeAppKey);
    if (active) {
        return `Active app: ${active.name}`;
    }
    return (host.value?.apps.length ?? 0) === 1 ? host.value?.apps[0]?.name ?? 'No app' : 'Active app (follows the editor)';
});

function onTarget(event: Event): void {
    store.setTarget((event.target as HTMLSelectElement).value);
}
</script>

<style scoped>
.app-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--gap);
    flex-wrap: wrap;
    padding: 6px var(--pad) 0;
    border-bottom: 1px solid var(--border);
}

.tabs {
    display: flex;
    gap: 2px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
}

.tabs::-webkit-scrollbar {
    display: none;
}

.tab {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    padding: 6px 10px 7px;
    border: none;
    border-bottom: 2px solid transparent;
    background: none;
    cursor: pointer;
    color: var(--muted);
    font-weight: 500;
}

.tab:hover {
    color: var(--vscode-foreground);
}

.tab.active {
    color: var(--vscode-foreground);
    border-bottom-color: var(--vscode-focusBorder);
}

.actions {
    display: flex;
    align-items: center;
    gap: 4px;
    padding-bottom: 4px;
    min-width: 0;
}

.target select {
    max-width: 260px;
}
</style>
