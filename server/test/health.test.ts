import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { createPool } from '../src/db/pool';

const pool = createPool();
const app = createApp(pool, loadConfig());

afterAll(async () => {
  await pool.end();
});

describe('서버 뼈대(03-api §1)', () => {
  it('NFR-OPS-01 GET /api/health는 200과 {"ok":true}를 준다', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('NFR-OPS-01 개발 서버 기본 포트는 4000이고 PORT로 바꾼다', () => {
    expect(loadConfig({}).port).toBe(4000);
    expect(loadConfig({ PORT: '4100' }).port).toBe(4100);
  });

  it('NFR-QA-01 없는 /api 경로는 404 NOT_FOUND 응답 형식을 준다', async () => {
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: expect.any(String) } });
  });

  it('NFR-SEC-06 잘못된 JSON 본문은 400 VALIDATION_ERROR 응답 형식을 주고 스택을 넣지 않는다', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{ "title": ');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'VALIDATION_ERROR', message: expect.any(String) } });
    expect(JSON.stringify(res.body)).not.toMatch(/\bat \S+/);
  });

  it('NFR-QA-01 /api 밖의 경로는 API 404 응답을 쓰지 않는다(정적 파일·SPA용 자리)', async () => {
    const res = await request(app).get('/');

    expect(res.status).toBe(404);
    expect(res.body).not.toHaveProperty('error.code');
  });
});
