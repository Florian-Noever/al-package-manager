<template>
    <div
        ref="scroller"
        class="virtual-list"
        role="listbox"
        :aria-label="label"
        tabindex="0"
        @keydown="onKey"
        @scroll.passive="onScroll"
    >
        <div :style="{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }">
            <div
                v-for="row in virtualizer.getVirtualItems()"
                :key="String(row.key)"
                class="virtual-row"
                :style="{ transform: `translateY(${row.start}px)`, height: `${row.size}px` }"
            >
                <slot :item="items[row.index]" :index="row.index" />
            </div>
        </div>
    </div>
</template>

<script setup lang="ts" generic="T extends { key: string }">
import { useVirtualizer } from '@tanstack/vue-virtual';
import { computed, useTemplateRef, watch } from 'vue';

const props = defineProps<{ items: readonly T[]; rowHeight: number; selectedKey?: string | undefined; label: string }>();
const emit = defineEmits<{ select: [item: T]; endReached: [] }>();

const scroller = useTemplateRef<HTMLDivElement>('scroller');

const virtualizer = useVirtualizer(computed(() => ({
    count: props.items.length,
    getScrollElement: () => scroller.value,
    estimateSize: () => props.rowHeight,
    overscan: 8,
    getItemKey: (index: number) => props.items[index]?.key ?? index,
})));

watch(() => props.items.length, () => {
    virtualizer.value.measure();
});

function onScroll(): void {
    const element = scroller.value;
    if (element && element.scrollTop + element.clientHeight > element.scrollHeight - props.rowHeight * 6) {
        emit('endReached');
    }
}

function onKey(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
        return;
    }
    event.preventDefault();
    const current = props.items.findIndex(item => item.key === props.selectedKey);
    const next = Math.min(props.items.length - 1, Math.max(0, current + (event.key === 'ArrowDown' ? 1 : -1)));
    const item = props.items[next];
    if (item) {
        emit('select', item);
        virtualizer.value.scrollToIndex(next, { align: 'auto' });
    }
}
</script>

<style scoped>
.virtual-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    outline: none;
}

.virtual-row {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
}
</style>
