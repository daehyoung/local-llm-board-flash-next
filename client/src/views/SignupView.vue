<script setup lang="ts">
import { ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { isApiError } from '@/api/client';
import type { ApiErrorDetail } from '@/api/types';
import { useAuthStore } from '@/stores/auth';
import { safeRedirect } from '@/utils/redirect';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const email = ref('');
const displayName = ref('');
const password = ref('');
const passwordConfirm = ref('');
const message = ref('');
/** 서버 400의 details(03-api §1)를 필드 아래에 보인다. */
const details = ref<ApiErrorDetail[]>([]);
const busy = ref(false);

function errorOf(path: string): string[] {
  return details.value.filter((detail) => detail.path === path).map((detail) => detail.message);
}

async function onSubmit(): Promise<void> {
  message.value = '';
  details.value = [];

  // 확인 불일치는 서버에 보내지 않는다(04-screens §4 SignupView).
  if (password.value !== passwordConfirm.value) {
    message.value = '비밀번호가 일치하지 않습니다.';
    return;
  }

  busy.value = true;
  try {
    // FR-AUTH-01: 가입과 동시에 로그인되고, 성공하면 목록(또는 redirect)으로 간다.
    await auth.signup({ email: email.value, displayName: displayName.value, password: password.value });
    await router.replace(safeRedirect(route.query.redirect));
  } catch (error) {
    if (isApiError(error)) {
      message.value = error.message;
      details.value = error.details ?? [];
    } else {
      message.value = '서버에 연결할 수 없습니다.';
    }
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
          <v-card-title class="text-h6">회원가입</v-card-title>
          <v-card-text>
            <v-alert v-if="message" color="error" variant="tonal" density="compact" class="mb-4" :text="message" />

            <form novalidate @submit.prevent="onSubmit">
              <v-text-field
                v-model="email"
                label="이메일"
                name="email"
                type="email"
                autocomplete="username"
                :error-messages="errorOf('email')"
              />
              <v-text-field
                v-model="displayName"
                label="표시 이름"
                name="displayName"
                autocomplete="nickname"
                hint="2~30자"
                persistent-hint
                :error-messages="errorOf('displayName')"
              />
              <v-text-field
                v-model="password"
                label="비밀번호"
                name="password"
                type="password"
                autocomplete="new-password"
                hint="8~128자"
                persistent-hint
                :error-messages="errorOf('password')"
              />
              <v-text-field
                v-model="passwordConfirm"
                label="비밀번호 확인"
                name="passwordConfirm"
                type="password"
                autocomplete="new-password"
              />
              <v-btn type="submit" color="primary" block class="mt-4" :loading="busy">가입</v-btn>
            </form>
          </v-card-text>
          <v-card-actions>
            <RouterLink to="/login" class="text-body-2">로그인</RouterLink>
          </v-card-actions>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>
