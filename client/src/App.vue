<script setup lang="ts">
import DefaultLayout from '@/layouts/DefaultLayout.vue';
import { useNotify } from '@/composables/notify';

const notify = useNotify();
</script>

<template>
  <v-app>
    <DefaultLayout />

    <!-- 전역 알림은 하나만(04-screens §1) -->
    <v-snackbar v-model="notify.visible" :color="notify.color" :timeout="notify.timeout" location="top">
      {{ notify.message }}
      <template v-slot:actions>
        <v-btn variant="text" @click="notify.visible = false">닫기</v-btn>
      </template>
    </v-snackbar>
  </v-app>
</template>
