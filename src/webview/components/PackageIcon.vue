<template>
    <img
        v-if="icon && !failed"
        class="package-icon"
        :class="{ tile: icon.tile }"
        :src="icon.url"
        alt=""
        :style="{ width: `${size}px`, height: `${size}px`, padding: icon.tile ? `${Math.round(size * 0.04)}px` : undefined }"
        @error="failed = true"
    >
    <span
        v-else
        class="package-icon monogram"
        aria-hidden="true"
        :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.38)}px`, background: `hsl(${colour} 45% 42%)` }"
    >{{ letters }}</span>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { hue, initials } from '../format';
import { useStore } from '../store';

import type { IconDto } from '@shared/dto';

const props = withDefaults(
    defineProps<{ title: string; publisher: string; appId?: string | undefined; image?: string | undefined; tile?: boolean; size?: number }>(),
    { appId: undefined, image: undefined, tile: false, size: 32 },
);

const store = useStore();
const failed = ref(false);
const letters = computed(() => initials(props.title, props.publisher));
const colour = computed(() => hue(props.publisher || props.title));

const icon = computed((): IconDto | undefined => {
    if (props.image) {
        return { url: props.image, tile: props.tile };
    }
    return props.appId ? store.icons.get(props.appId) ?? undefined : undefined;
});

watch(() => icon.value?.url, () => {
    failed.value = false;
});

watch(
    [() => props.appId, () => props.publisher, () => props.image, store.icons.generation],
    (_current, _previous, onCleanup) => {
        if (props.appId && !props.image) {
            onCleanup(store.icons.request(props.appId, props.publisher));
        }
    },
    { immediate: true },
);
</script>

<style scoped>
.package-icon {
    flex: none;
    border-radius: 6px;
    object-fit: contain;
}

.tile {
    box-sizing: border-box;
    background: #f3f2f1;
}

.monogram {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-weight: 600;
    letter-spacing: 0.02em;
    user-select: none;
}
</style>
