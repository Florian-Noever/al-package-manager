<template>
    <span class="icon" :class="{ spin }" aria-hidden="true" v-html="icon" />
</template>

<script setup lang="ts">
defineProps<{ icon: string; spin?: boolean }>();
</script>
