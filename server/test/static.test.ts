import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp, defaultStaticDir } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { createPool } from '../src/db/pool';

/**
 * 03-api §8의 운영 모드 정적 파일 서비스(NFR-OPS-01).
 * 실제 `client/dist`는 빌드 산출물이라 커밋하지 않는다(00-overview §5). 그래서 테스트는 같은 모양의
 * 가짜 산출물(`test/fixtures/static/`)을 `options.staticDir`으로 넣어서 돌린다.
 */

const FIXTURE_DIR = fileURLToPath(new URL('./fixtures/static', import.meta.url));
const INDEX_MARKER = '운영 모드 화면(가짜 빌드)';

const pool = createPool();
/** `npm start`가 만드는 설정(NODE_ENV=production). */
const production: Config = loadConfig({ ...process.env, NODE_ENV: 'production' });

function productionApp(staticDir: string = FIXTURE_DIR) {
  return createApp(pool, production, { staticDir });
}

afterAll(async () => {
  await pool.end();
});

describe('운영 모드 정적 파일과 SPA 폴백(03-api §8, NFR-OPS-01)', () => {
  it('NFR-OPS-01 운영 모드 GET /는 화면(index.html)을 준다', async () => {
    const res = await request(productionApp()).get('/');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain(INDEX_MARKER);
  });

  it('NFR-OPS-01 화면 경로는 새로고침해도 화면(index.html)을 준다', async () => {
    const app = productionApp();

    for (const path_ of ['/posts/1', '/posts/new', '/admin/users', '/login', '/깊은/경로/3단계']) {
      const res = await request(app).get(path_);
      expect(res.status, path_).toBe(200);
      expect(res.text, path_).toContain(INDEX_MARKER);
    }
  });

  it('NFR-OPS-01 화면 경로는 메서드 확인(HEAD)에도 화면을 준다', async () => {
    const res = await request(productionApp()).head('/posts/1');

    expect(res.status).toBe(200);
  });

  it('NFR-OPS-01 빌드 산출물에 있는 자산은 화면 대신 그 파일 그대로 준다', async () => {
    const res = await request(productionApp()).get('/assets/app.js');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/javascript/);
    expect(res.text).toContain('board 가짜 자산');
  });

  it('NFR-QA-01 운영 모드에서도 없는 /api 경로는 화면이 아니라 JSON 404다', async () => {
    const res = await request(productionApp()).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.text).not.toContain(INDEX_MARKER);
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: expect.any(String) } });
  });

  it('NFR-SEC-03 운영 모드에서 /api 밖의 변경 요청은 화면으로 돌리지 않는다', async () => {
    const res = await request(productionApp()).post('/posts');

    expect(res.status).toBe(404);
    expect(res.text).not.toContain(INDEX_MARKER);
  });

  it('NFR-QA-01 개발·테스트 모드(createApp(pool, config))는 화면을 서비스하지 않는다', async () => {
    const development = loadConfig({ ...process.env, NODE_ENV: 'development' });
    const app = createApp(pool, development, { staticDir: FIXTURE_DIR });

    const res = await request(app).get('/');
    expect(res.status).toBe(404);
    expect(res.text).not.toContain(INDEX_MARKER);
  });

  it('NFR-OPS-01 기본 정적 파일 루트는 서버 실행 폴더와 상관없이 저장소의 client/dist다', () => {
    // 앵커를 다르게 잡는다(가짜 산출물 자리 server/test/fixtures/static → 네 단계 위 = 저장소). 깊이 하나라도 틀리면 실패한다.
    expect(defaultStaticDir()).toBe(path.resolve(FIXTURE_DIR, '../../../../client/dist'));
  });

  it('NFR-OPS-01 운영 모드에 빌드 산출물이 없으면 기동을 멈추고 npm run build를 안내한다', () => {
    expect(() => productionApp(path.join(FIXTURE_DIR, '빌드_안_함'))).toThrow(/npm run build/);
  });

  it('NFR-OPS-01 `APP_ORIGIN`을 비워 두면(또는 이 줄이 없으면) NODE_ENV로 고른다', () => {
    expect(loadConfig({ NODE_ENV: 'production', APP_ORIGIN: '' }).appOrigin).toBe('http://localhost:4000');
    expect(loadConfig({ NODE_ENV: 'development', APP_ORIGIN: '' }).appOrigin).toBe('http://localhost:5173');
    expect(loadConfig({ NODE_ENV: 'production', PORT: '4300', APP_ORIGIN: '' }).appOrigin).toBe('http://localhost:4300');
  });

  it('NFR-OPS-01 `APP_ORIGIN` 형식이 틀리면 기동을 멈춘다', () => {
    expect(() => loadConfig({ APP_ORIGIN: 'localhost:5173' })).toThrow();
  });

  it('NFR-OPS-01 운영 모드 Origin 기본값은 서버 자신의 주소(`PORT`)이고 설정 값이 있으면 그 값이 앞선다', () => {
    expect(loadConfig({ NODE_ENV: 'production' }).appOrigin).toBe('http://localhost:4000');
    expect(loadConfig({ NODE_ENV: 'production', PORT: '4300' }).appOrigin).toBe('http://localhost:4300');
    // `.env`에 개발 값이 남아 있으면 그 값이 우선이다. 운영 모드에서 변경 요청 403의 원인이다(README 6·9절).
    expect(loadConfig({ NODE_ENV: 'production', APP_ORIGIN: 'http://localhost:5173' }).appOrigin).toBe(
      'http://localhost:5173',
    );
  });
});
