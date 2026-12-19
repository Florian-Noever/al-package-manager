<template>
    <div class="package-row" :class="{ selected }" role="option" :aria-selected="selected" @click="$emit('select')">
        <PackageIcon :title="row.title" :publisher="row.publisher" :app-id="row.appId" :image="row.iconUrl" />
        <div class="text">
            <div class="line">
                <span class="title ellipsis">{{ row.title }}</span>
                <span class="publisher ellipsis muted">by {{ row.publisher || 'unknown publisher' }}</span>
            </div>
            <div class="description ellipsis muted">{{ row.description || row.packageId }}</div>
        </div>
        <div class="side">
            <span v-if="row.installedVersion && row.updateAvailable" class="version update" :title="`Installed ${row.installedVersion}, newer ${row.latestVersion} available`">
                <SvgIcon :icon="Icon.arrowUp" />{{ row.latestVersion }}
            </span>
            <span v-else class="version">{{ row.latestVersion }}</span>
            <span class="badges">
                <span v-if="row.country" class="badge outline">{{ row.country }}</span>
                <span v-if="row.installedVersion" class="badge ok" :title="`Installed ${row.installedVersion}`"><SvgIcon :icon="Icon.check" />{{ row.installedVersion }}</span>
                <span v-else-if="row.referencedVersion" class="badge warn" :title="`Referenced in app.json (${row.referencedVersion}) but not in the package cache`">app.json</span>
            </span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { Icon } from '../icons';
import PackageIcon from './PackageIcon.vue';
import SvgIcon from './SvgIcon.vue';

import type { PackageRowDto } from '@shared/dto';

defineProps<{ row: PackageRowDto; selected: boolean }>();
defineEmits<{ select: [] }>();
</script>

<style scoped>
.package-row {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 100%;
    padding: 0 var(--pad);
    cursor: pointer;
    border-bottom: 1px solid transparent;
}

.package-row:hover {
    background: var(--hover);
}

.package-row.selected {
    background: var(--selected);
    color: var(--selected-foreground);
}

.package-row.selected .muted {
    color: inherit;
    opacity: 0.85;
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
    gap: 6px;
    min-width: 0;
}

.title {
    font-weight: 600;
    flex: none;
    max-width: 70%;
}

.publisher {
    min-width: 0;
}

.side {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 3px;
    flex: none;
}

.version {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    font-variant-numeric: tabular-nums;
}

.version.update {
    color: var(--info);
}

.badges {
    display: flex;
    gap: 4px;
}
</style>
