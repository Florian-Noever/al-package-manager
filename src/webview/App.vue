<template>
    <AppHeader />
    <SourcesView v-if="store.page.value === 'sources'" />
    <main v-else class="body" :class="effectiveLayout">
        <section v-show="effectiveLayout === Layout.wide || !store.showDetails.value" class="list-pane">
            <BrowseView v-if="store.tab.value === Tab.browse" />
            <InstalledView v-else-if="store.tab.value === Tab.installed" />
            <MissingView v-else-if="store.tab.value === Tab.missing" />
            <ConsolidateView v-else-if="store.tab.value === Tab.consolidate" />
            <UpdatesView v-else />
        </section>
        <div
            v-if="effectiveLayout === Layout.wide"
            class="splitter"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize the details pane"
            tabindex="0"
            @pointerdown="startResize"
            @keydown.left.prevent="store.detailsWidth.value = Math.min(900, store.detailsWidth.value + 20)"
            @keydown.right.prevent="store.detailsWidth.value = Math.max(280, store.detailsWidth.value - 20)"
        />
        <aside
            v-show="effectiveLayout === Layout.wide || store.showDetails.value"
            class="details-pane"
            :style="effectiveLayout === Layout.wide ? { width: `${store.detailsWidth.value}px` } : {}"
        >
            <DetailsPane />
        </aside>
    </main>
    <OperationBar />
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';

import { Layout, Tab } from '@shared/dto';
import AppHeader from './components/AppHeader.vue';
import BrowseView from './components/BrowseView.vue';
import ConsolidateView from './components/ConsolidateView.vue';
import DetailsPane from './components/DetailsPane.vue';
import InstalledView from './components/InstalledView.vue';
import MissingView from './components/MissingView.vue';
import OperationBar from './components/OperationBar.vue';
import SourcesView from './components/SourcesView.vue';
import UpdatesView from './components/UpdatesView.vue';
import { useStore } from './store';

const NARROW = 700;

const store = useStore();
const width = ref(window.innerWidth);
const effectiveLayout = computed(() => (store.layout === Layout.compact || width.value < NARROW ? Layout.compact : Layout.wide));

const onResize = (): void => {
    width.value = window.innerWidth;
};

function startResize(event: PointerEvent): void {
    const startX = event.clientX;
    const startWidth = store.detailsWidth.value;
    const move = (moveEvent: PointerEvent): void => {
        store.detailsWidth.value = Math.min(900, Math.max(280, startWidth + startX - moveEvent.clientX));
    };
    const up = (): void => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
}

onMounted(() => window.addEventListener('resize', onResize));
onUnmounted(() => window.removeEventListener('resize', onResize));
</script>

<style scoped>
.body {
    flex: 1;
    min-height: 0;
    display: flex;
}

.list-pane {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
}

.details-pane {
    flex: none;
    min-width: 0;
    border-left: 1px solid var(--border);
}

.compact .details-pane {
    flex: 1;
    border-left: none;
}

.splitter {
    flex: none;
    width: 4px;
    margin-right: -4px;
    cursor: col-resize;
    z-index: 1;
}

.splitter:hover,
.splitter:focus-visible {
    background: var(--vscode-sash-hoverBorder, var(--vscode-focusBorder));
}
</style>
