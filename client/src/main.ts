import { createApp } from 'vue';
import { createPinia } from 'pinia';

import { setUnauthorizedHandler } from '@/api/client';
import App from '@/App.vue';
import router from '@/router';
import vuetify from '@/plugins/vuetify';
import { useAuthStore } from '@/stores/auth';

async function bootstrap(): Promise<void> {
  const app = createApp(App);
  const pinia = createPinia();

  app.use(pinia);
  app.use(vuetify);

  // 401을 받으면 로그인 상태를 끊는다(04-screens §1). 스토어를 쓸 수 있는 자리에 붙이므로 여기서 등록한다.
  const auth = useAuthStore(pinia);
  setUnauthorizedHandler(() => auth.clear());

  // 마운트하기 전에 /api/auth/me를 한 번 기다린다. 401이면 비회원이다(04-screens §1).
  // 라우터를 설치하는 순간 첫 내비게이션이 시작된다. 따라서 **라우터를 설치하기 전에** 끝내야 가드가 회원 상태를 알고 돈다.
  // 순서가 뒤집히면 로그인한 회원이 `/posts/new`를 새로고침했을 때 가드가 먼저 달려 로그인 화면으로 쫓아낸다(I-2.5 e2e에서 발견).
  await auth.fetchMe();

  app.use(router);
  app.mount('#app');
}

void bootstrap();
