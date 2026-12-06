<script setup lang="ts">
import { ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { isApiError } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { safeRedirect } from '@/utils/redirect';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const email = ref('');
const password = ref('');
/** 서버 메시지를 그대로 보인다(04-screens §4 LoginView). */
const message = ref('');
const busy = ref(false);

function failureMessage(error: unknown): string {
  if (!isApiError(error)) return '서버에 연결할 수 없습니다.';
  // FR-AUTH-05: 거부되는 동안은 다시 시도하라는 문구를 쓴다.
  if (error.status === 429) return '잠시 후 다시 시도하세요.';
  // FR-AUTH-02: 이메일/비밀번호 오류와 비활성 계정은 서버가 준 문구를 그대로 쓴다.
  return error.message;
}

async function onSubmit(): Promise<void> {
  message.value = '';
  busy.value = true;
  try {
    await auth.login({ email: email.value, password: password.value });
    await router.replace(safeRedirect(route.query.redirect));
  } catch (error) {
    message.value = failureMessage(error);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <v-container>
    <v-row justify="center">
      <v-col cols="12" sm="8" md="6" lg="5">
        <v-card variant="outlined">
          <v-card-title class="text-h6">로그인</v-card-title>
          <v-card-text>
            <v-alert v-if="message" color="error" variant="tonal" density="compact" class="mb-4" :text="message" />

            <form novalidate @submit.prevent="onSubmit">
              <v-text-field
                v-model="email"
                label="이메일"
                name="email"
                type="email"
                autocomplete="username"
              />
              <v-text-field
                v-model="password"
                label="비밀번호"
                name="password"
                type="password"
                autocomplete="current-password"
              />
              <v-btn type="submit" color="primary" block :loading="busy">로그인</v-btn>
            </form>
          </v-card-text>
          <v-card-actions>
            <RouterLink to="/signup" class="text-body-2">회원가입</RouterLink>
          </v-card-actions>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>
