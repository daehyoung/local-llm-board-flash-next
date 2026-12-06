<script setup lang="ts">
import { RouterLink } from 'vue-router';
</script>

<template>
  <v-container>
    <h1 class="text-h6 mb-2">페이지를 찾을 수 없습니다.</h1>
    <p class="text-body-2 text-medium-emphasis mb-4">주소가 잘못되었거나 더 이상 없는 화면입니다.</p>
    <RouterLink to="/" class="text-body-2">목록으로</RouterLink>
  </v-container>
</template>
