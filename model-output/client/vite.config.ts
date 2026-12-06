import vue from '@vitejs/plugin-vue';
import vuetify from 'vite-plugin-vuetify';
import { defineConfig } from 'vite';

// 클라이언트 개발 서버(5173)에서 `/api`를 서버(4000)로 프록시한다(00-overview §5, 04-screens §1).
export default defineConfig({
  plugins: [
    vue(),
    // 컴포넌트·스타일을 자동 import한다(04-screens §1).
    vuetify({ autoImport: true }),
  ],
  resolve: {
    alias: { '@': new URL('./src', import.meta.url).pathname },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:4000',
    },
  },
});
