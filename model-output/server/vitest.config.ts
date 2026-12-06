import { defineConfig } from 'vitest/config';

// 테스트 파일들이 같은 DB를 쓰므로 하나씩 실행한다(00-overview §7).
export default defineConfig({
  test: {
    fileParallelism: false,
    globalSetup: ['test/global-setup.ts'],
    setupFiles: ['test/setup.ts'],
  },
});
