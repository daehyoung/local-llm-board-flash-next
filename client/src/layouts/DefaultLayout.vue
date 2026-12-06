<script setup lang="ts">
import { ref, watchEffect } from 'vue';
import { RouterLink, RouterView, useRouter } from 'vue-router';
import { useDisplay } from 'vuetify';
import CategoryTree from '@/components/CategoryTree.vue';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const router = useRouter();

// 960px 미만(smAndDown)에서는 접히고 앱바의 메뉴 버튼으로 연다(04-screens §3).
const { smAndDown } = useDisplay();
const drawer = ref(!smAndDown.value);
watchEffect(() => {
  drawer.value = !smAndDown.value;
});

async function onLogout(): Promise<void> {
  try {
    await auth.logout();
  } catch (error) {
    // 서버가 세션을 지우지 못해도 화면은 로그아웃 상태로 되린다(다음 요청의 401로 실제 세션이 끊긴다).
    console.warn('logout', error);
  } finally {
    auth.clear();
    await router.push('/');
  }
}
</script>

<template>
  <v-layout>
    <v-app-bar density="compact" flat>
      <template v-if="smAndDown" #prepend>
        <v-btn variant="text" icon="mdi-menu" aria-label="메뉴 열기" @click="drawer = !drawer" />
      </template>

      <v-app-bar-title>
        <RouterLink to="/" class="text-inherit text-decoration-none">게시판</RouterLink>
      </v-app-bar-title>

      <template #append>
        <!-- 비회원 -->
        <template v-if="!auth.user">
          <v-btn variant="text" to="/login">로그인</v-btn>
          <v-btn variant="text" to="/signup">회원가입</v-btn>
        </template>
        <!-- 회원 -->
        <template v-else>
          <span class="text-body-2 mx-2">{{ auth.user?.displayName }}</span>
          <v-btn variant="text" to="/posts/new">글쓰기</v-btn>
          <v-btn variant="text" @click="onLogout">로그아웃</v-btn>
          <!-- 관리자 -->
          <v-menu v-if="auth.isAdmin">
            <template v-slot:activator="{ props }">
              <v-btn variant="text" v-bind="props">관리</v-btn>
            </template>
            <v-list density="compact">
              <v-list-item title="카테고리 관리" link to="/admin/categories" />
              <v-list-item title="사용자 관리" link to="/admin/users" />
            </v-list>
          </v-menu>
        </template>
      </template>
    </v-app-bar>

    <v-navigation-drawer v-model="drawer" :temporary="smAndDown">
      <CategoryTree />
    </v-navigation-drawer>

    <v-main>
      <RouterView />
    </v-main>
  </v-layout>
</template>
