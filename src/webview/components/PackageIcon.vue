<template>
    <img v-if="image" class="package-icon" :src="image" alt="" :style="{ width: `${size}px`, height: `${size}px` }">
    <span
        v-else
        class="package-icon monogram"
        aria-hidden="true"
        :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.38)}px`, background: `hsl(${colour} 45% 42%)` }"
    >{{ letters }}</span>
</template>

<script setup lang="ts">
import { computed } from 'vue';

import { hue, initials } from '../format';

const props = withDefaults(defineProps<{ title: string; publisher: string; image?: string | undefined; size?: number }>(), { image: undefined, size: 32 });

const letters = computed(() => initials(props.title, props.publisher));
const colour = computed(() => hue(props.publisher || props.title));
</script>

<style scoped>
.package-icon {
    flex: none;
    border-radius: 6px;
    object-fit: contain;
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
