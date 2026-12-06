import { createRouter, createWebHistory } from 'vue-router';
import type { RouteRecordRaw } from 'vue-router';
import { useNotify } from '@/composables/notify';
import { useAuthStore } from '@/stores/auth';

declare module 'vue-router' {
  interface RouteMeta {
    /** 회원만(04-screens §2) */
    requiresAuth?: boolean;
    /** 관리자만(04-screens §2) */
    requiresAdmin?: boolean;
  }
}

const routes: RouteRecordRaw[] = [
  { path: '/', name: 'post-list', component: () => import('@/views/PostListView.vue') },
  // '/posts/new'는 '/posts/:id'보다 앞에 있어야 작성 화면이 상세 화면에 잡히지 않는다.
  { path: '/posts/new', name: 'post-new', component: () => import('@/views/PostEditView.vue'), meta: { requiresAuth: true } },
  { path: '/posts/:id', name: 'post-detail', component: () => import('@/views/PostDetailView.vue') },
  { path: '/posts/:id/edit', name: 'post-edit', component: () => import('@/views/PostEditView.vue'), meta: { requiresAuth: true } },
  { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue') },
  { path: '/signup', name: 'signup', component: () => import('@/views/SignupView.vue') },
  { path: '/admin/categories', name: 'admin-categories', component: () => import('@/views/admin/CategoryAdminView.vue'), meta: { requiresAdmin: true } },
  { path: '/admin/users', name: 'admin-users', component: () => import('@/views/admin/UserAdminView.vue'), meta: { requiresAdmin: true } },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@/views/NotFoundView.vue') },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
});

router.beforeEach((to) => {
  const auth = useAuthStore();

  // requiresAdmin: 관리자가 아니면 목록으로 돌려보낸다. 비회원도 관리자가 아니므로 같은 길이다(04-screens §2).
  if (to.meta.requiresAdmin && !auth.isAdmin) {
    useNotify().error('권한이 없습니다.');
    return { path: '/' };
  }
  // requiresAuth: 비회원은 로그인 화면으로 가되, 로그인 성공 뒤 돌아올 경로를 남긴다.
  if (to.meta.requiresAuth && !auth.user) {
    return { path: '/login', query: { redirect: to.fullPath } };
  }
  return true;
});

export default router;
