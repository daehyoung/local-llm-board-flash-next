import { loadConfig, loadEnvFile } from './config';
import { createPool } from './db/pool';
import { createApp, defaultStaticDir } from './app';

// 00-overview §3: 환경변수 로드 → createPool → createApp → listen
loadEnvFile();

const config = loadConfig();
const pool = createPool();

// 운영 모드에서 `client/dist`가 없는 것처럼 설치자가 먼저 고쳐야 하는 문제는 스택 대신 문장으로 알린다(03-api §8).
try {
  await start();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  await pool.end();
  process.exitCode = 1;
}

async function start(): Promise<void> {
  const app = createApp(pool, config);

  const server = app.listen(config.port, () => {
    // 운영 모드에서는 화면 자리와 Origin 검사 기준을 함께 보여 준다. 로그인 403의 원인이 두 번째 것이다(README 6절).
    const staticText =
      config.nodeEnv === 'production' ? ` 화면=${defaultStaticDir()} origin=${config.appOrigin}` : '';
    console.log(`board 서버 실행 중: http://localhost:${config.port} (env=${config.nodeEnv})${staticText}`);
  });

  // 개발 서버를 띄우고 끈다(AGENTS 규칙). 종료 중이던 연결은 정리하고 끝낸다.
  function shutdown(signal: string): void {
    console.log(`${signal} received — 서버를 종료합니다.`);
    server.close((err) => {
      if (err) console.error(err);
      void pool.end().finally(() => process.exit(0));
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
