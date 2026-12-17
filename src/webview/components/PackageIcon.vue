<template>
    <img
        v-if="image && !failed"
        class="package-icon"
        :src="image"
        alt=""
        :style="{ width: `${size}px`, height: `${size}px` }"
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

const props = withDefaults(defineProps<{ title: string; publisher: string; image?: string | undefined; size?: number }>(), { image: undefined, size: 32 });

const failed = ref(false);
const letters = computed(() => initials(props.title, props.publisher));

watch(() => props.image, () => {
    failed.value = false;
});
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
