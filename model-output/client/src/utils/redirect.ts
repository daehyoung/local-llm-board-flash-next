import type { LocationQuery } from 'vue-router';

/**
 * 로그인 성공 뒤 돌아갈 경로(04-screens §2의 `redirect`).
 * 이 앱의 절대 경로만 받는다. `//host/`나 `http://`는 상대 경로로 해석될 수 있어 목록으로 돌아간다.
 */
export function safeRedirect(redirect: LocationQuery['redirect']): string {
  if (typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//')) {
    return redirect;
  }
  return '/';
}
