import { defineConfig } from '@playwright/test';

/**
 * 화면 e2e 설정(00-overview §8). `e2e/`의 테스트를 두 개의 뷰포트로 돌린다.
 * - `desktop`(1280×800): 제목에 `@narrow`가 **없는** 테스트.
 * - `narrow`(360×740): 제목에 `@narrow`가 **있는** 테스트(NFR-UX-02의 360px 가로 넘침, 960px 미만 접힘).
 *
 * `workers: 1` — e2e DB(`board_e2e`) 하나를 같이 쓰기 때문(§8). `retries: 0` — 같은 테스트가 DB를
 * 두 번 건드리게 하고 싶지 않다. 실패하면 `test-results/`의 트레이스와 스크린샷으로 본다.
 */

const DESKTOP_VIEWPORT = { width: 1280, height: 800 };
const NARROW_VIEWPORT = { width: 360, height: 740 };
const NARROW = '@narrow';

/** e2e용 DB 이름(00-overview §6). 서버 개발 DB(`board`)와 vitest 테스트 DB(`board_test`)는 쓰지 않는다. */
const e2eDatabase = process.env.E2E_PGDATABASE ?? 'board_e2e';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  workers: 1,
  retries: 0,
  // 목록 출력 + 실패한 뒤에 사람이 볼 `playwright-report/`(§8는 gitignore에 넣는다고 적었다).
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:5173',
    browserName: 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { viewport: DESKTOP_VIEWPORT }, grepInvert: new RegExp(NARROW) },
    { name: 'narrow', use: { viewport: NARROW_VIEWPORT }, grep: new RegExp(NARROW) },
  ],
  // 두 개발 서버를 띄우고 끝나면 끈다. 포트가 이미 쓰이고 있으면 실패한다 — 남은 서버를 찾는 신호다(§8).
  webServer: [
    {
      command: 'npm run dev:server',
      // 서버 개발 DB 대신 e2e DB를 쓴다. `server/.env`가 이 값을 덮지 않는다(process.loadEnvFile은 이미 있는 값을 건드리지 않는다).
      env: {
        PGDATABASE: e2eDatabase,
        // 첨부 한도를 작게 잡는다(05-plan I-5.2). 1MB를 넘는 파일은 e2e에서 금세 만들 수 있고,
        // 화면이 미리 막는 기준과 서버가 거부하는 기준이 **같은 값**이어야 한다(03-api §9 7번).
        ATTACHMENT_MAX_BYTES: '1048576',
        ATTACHMENT_MAX_COUNT: '3',
        // 가입 금지 이름(FR-AUTH-06): e2e는 **서버가 쓰는 값에 상관없이** 같은 판정을 봐야 한다(`server/.env`가 다른 목록을 들고 있어도 된다).
        // 값은 기본 목록과 같고, 기본 목록 자체는 서버 단위 테스트(`auth.test.ts > FR-AUTH-06 설정…`)가 고정한다.
        RESERVED_ACCOUNT_NAMES: 'root,admin,administrator,system,dba,관리자,운영자,시스템',
      },
      url: 'http://localhost:4000/api/health',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'npm run dev:client',
      url: 'http://localhost:5173',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
