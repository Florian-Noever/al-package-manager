<template>
    <div v-if="store.operations.value.length > 0" class="operations" role="status" aria-live="polite">
        <div v-for="operation in store.operations.value" :key="operation.id" class="operation" :class="operation.state">
            <SvgIcon :icon="iconFor(operation.state)" :spin="operation.state === OperationState.running" />
            <span class="title">{{ operation.title }}</span>
            <span class="message muted ellipsis">{{ operation.message }}</span>
            <progress v-if="operation.state === OperationState.running && operation.percent !== undefined" :value="operation.percent" max="100" />
            <button v-if="operation.state === OperationState.running" type="button" class="icon-btn" title="Cancel" @click="store.cancel(operation.id)">
                <SvgIcon :icon="Icon.close" />
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { OperationState } from '@shared/dto';
import { Icon } from '../icons';
import { useStore } from '../store';
import SvgIcon from './SvgIcon.vue';

const store = useStore();

function iconFor(state: OperationState): string {
    switch (state) {
        case OperationState.running:
            return Icon.loading;
        case OperationState.done:
            return Icon.check;
        case OperationState.failed:
            return Icon.error;
        case OperationState.cancelled:
            return Icon.close;
    }
}
</script>

<style scoped>
.operations {
    border-top: 1px solid var(--border);
    background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
}

.operation {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px var(--pad);
    font-size: 12px;
}

.operation.done {
    color: var(--ok);
}

.operation.failed {
    color: var(--bad);
}

.title {
    font-weight: 600;
    flex: none;
}

.message {
    flex: 1;
    min-width: 0;
}

progress {
    width: 120px;
    height: 6px;
    accent-color: var(--vscode-progressBar-background);
}
</style>
