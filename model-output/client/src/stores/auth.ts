import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import * as authApi from '../api/auth';
import { isApiError } from '../api/client';
import type { LoginInput, SignupInput } from '../api/auth';
import type { User } from '../api/types';

/** 로그인 상태 한 곳(04-screens §1). 401을 받으면 clear()가 불린다(api/client.ts). */
export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null);
  /** /api/auth/me를 한 번이라도 마친 적이 있는지. 새로고침 직후와 구분할 때 쓴다. */
  const loaded = ref(false);

  const isMember = computed(() => user.value !== null);
  const isAdmin = computed(() => user.value?.role === 'admin');

  function clear(): void {
    user.value = null;
    loaded.value = true;
  }

  /** 마운트 전에 한 번 부른다(04-screens §1). 401은 비회원이므로 오류로 취급하지 않는다. */
  async function fetchMe(): Promise<void> {
    try {
      user.value = await authApi.me();
    } catch (error) {
      user.value = null;
      if (!isApiError(error) || error.status !== 401) console.warn('auth/me', error);
    } finally {
      loaded.value = true;
    }
  }

  async function login(input: LoginInput): Promise<User> {
    user.value = await authApi.login(input);
    loaded.value = true;
    return user.value;
  }

  /** 가입과 동시에 로그인된다(03-api §3: 201 User + 쿠키). */
  async function signup(input: SignupInput): Promise<User> {
    user.value = await authApi.signup(input);
    loaded.value = true;
    return user.value;
  }

  async function logout(): Promise<void> {
    await authApi.logout();
    clear();
  }

  return { user, loaded, isMember, isAdmin, clear, fetchMe, login, signup, logout };
});
