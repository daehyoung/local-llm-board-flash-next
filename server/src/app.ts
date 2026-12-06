import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import { ZodError } from 'zod';
import type { Config } from './config';
import { AppError, errorBody, type ErrorBody } from './lib/errors';
import { createRateLimiter } from './lib/rateLimit';
import { loadActor } from './middleware/auth';
import { requireOrigin } from './middleware/origin';
import { adminRouter } from './routes/admin';
import { attachmentsPolicyRouter, postAttachmentsRouter } from './routes/attachments';
import { authRouter } from './routes/auth';
import { categoriesRouter } from './routes/categories';
import { postsRouter } from './routes/posts';

type HandledError = { status: number; body: ErrorBody; log?: unknown };

export type AppOptions = {
  /** 운영 모드 정적 파일 루트(03-api §8). 기본값은 저장소의 `client/dist`(`defaultStaticDir()`). */
  staticDir?: string;
};

/** 저장소의 `client/dist`(클라이언트 빌드 산출물, 00-overview §5의 `npm run build`). 서버 파일 위치 기준으로 푼다. */
export function defaultStaticDir(): string {
  // 이 파일은 `server/src/app.ts`이므로 두 단계 위가 저장소 자리다(`server/src` → 저장소). 실행 폴더(cwd)는 보지 않는다.
  return fileURLToPath(new URL('../../client/dist', import.meta.url));
}

/**
 * 앱 팩토리. 테스트에서도 createApp(pool, config)로 만들어 supertest로 직접 호출한다(00-overview §3).
 * 순서는 항상: 본문 파서 → /api 라우터 → 없는 /api 경로 404 → (운영 모드) 정적 파일과 SPA 폴백 → 에러 처리(마지막).
 */
export function createApp(pool: Pool, config: Config, options: AppOptions = {}): Express {
  const app: Express = express();
  app.disable('x-powered-by');

  // 라우터는 createApp 안쪽에서 closure로 붙이거나 app.locals로 읽는다(I-1.3 이후 pool·config를 쓴다).
  app.locals.pool = pool;
  app.locals.config = config;

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // 로그인 시도 제한은 앱마다 하나씩(03-api §3). 같은 프로세스에서 앱 여러 개가 서로의 기록을 세지 않는다.
  const rateLimiter = createRateLimiter();

  const api = express.Router();
  // 쿠키로 실체를 붙이고(loadActor), 변경 요청은 출처를 확인한다(NFR-SEC-03). 라우터보다 앞에 둔다.
  api.use(loadActor(pool));
  api.use(requireOrigin(config));
  api.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });
  api.use('/auth', authRouter(pool, config, rateLimiter));
  api.use('/categories', categoriesRouter(pool));
  api.use('/posts', postsRouter(pool));
  // 첨부 파일(03-api §9). `/api/attachments/policy`와 `/api/posts/:id/attachments…`를 한 파일에서 만든다.
  // 아래 라우터의 경로 모양은 글 두 개(`/:postId/attachments`, `/:postId/attachments/:attachmentId`)이고
  // `postsRouter`의 경로는 글 한 개(`/`, `/:id`)라 서로의 요청을 뺏지 않는다.
  api.use('/attachments', attachmentsPolicyRouter(config));
  api.use('/posts', postAttachmentsRouter(pool, config));
  // 관리자 경로는 `/api/admin/*`(03-api §4·§7). requireAdmin은 라우터 안에서 부른다.
  api.use('/admin', adminRouter(pool));

  app.use('/api', api);

  // 없는 /api 경로는 404 NOT_FOUND(03-api §1). 정적 파일·SPA 경로는 건드리지 않는다.
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json(errorBody('NOT_FOUND', '요청한 경로를 찾을 수 없습니다.'));
  });

  // 운영 모드(NODE_ENV=production)에서만 화면(`client/dist`)을 같이 서비스한다(03-api §8).
  if (config.nodeEnv === 'production') {
    registerStatic(app, options.staticDir ?? defaultStaticDir());
  }

  // 에러 처리는 항상 마지막. 응답에 스택을 넣지 않고 서버 로그에만 남긴다(03-api §1).
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const { status, body, log } = handleUnknownError(err);
    if (log !== undefined) console.error(log);
    if (res.headersSent) return;
    res.status(status).json(body);
  });

  return app;
}

/**
 * 03-api §8의 운영 모드 정적 파일 서비스.
 * `express.static(client/dist)`를 등록하고, 그 뒤에 `/api`로 시작하지 않는 GET 요청에 `index.html`을 보낸다.
 * 빌드 산출물이 없으면 화면은 빈 페이지만 되어 설치자가 모르게 되므로 **기동을 멈춘다**(README의 `npm run build`).
 */
function registerStatic(app: Express, staticDir: string): void {
  const indexFile = path.join(staticDir, 'index.html');
  if (!existsSync(indexFile)) {
    throw new Error(
      `운영 모드 화면을 찾을 수 없습니다: ${indexFile}\n루트에서 npm run build를 먼저 실행하세요.`,
    );
  }

  // 해시된 자산(`assets/*`)을 이 미들웨어가 먼저 보낸다. `index` 기본값 덕분에 `/`도 여기서 끝난다.
  app.use(express.static(staticDir));

  // 화면 경로(`/posts/1`, `/login` …)는 화면이 owns한다. Express 5에서는 `'*'` 경로 문자열이 동작하지 않으므로 안에서 검사한다.
  app.use((req: Request, res: Response, next: NextFunction) => {
    // API와 API 404는 이미 앞에서 처리한다. 이 검사는 `/api`를 화면으로 돌리지 않으려는 것이다.
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(indexFile);
  });
}

/** 알 수 없는 오류를 03-api §1의 응답 형식으로 바꾼다. 500은 로그만 남긴다. */
export function handleUnknownError(err: unknown): HandledError {
  if (err instanceof AppError) {
    return { status: err.status, body: err.toBody() };
  }

  if (err instanceof ZodError) {
    return {
      status: 400,
      body: errorBody(
        'VALIDATION_ERROR',
        '입력이 올바르지 않습니다.',
        err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      ),
    };
  }

  // express.json이 만든 오류(body-parser): 잘못된 JSON, 1MB를 넘는 본문.
  const type = (err as { type?: string }).type;
  if (type === 'entity.parse.failed') {
    return { status: 400, body: errorBody('VALIDATION_ERROR', '요청 본문이 올바른 JSON이 아닙니다.') };
  }
  if (type === 'entity.too.large') {
    return { status: 400, body: errorBody('VALIDATION_ERROR', '요청이 너무 큽니다(1MB 이내).') };
  }

  const stack = err instanceof Error ? err.stack : err;
  return {
    status: 500,
    body: errorBody('INTERNAL', '서버 오류가 발생했습니다.'),
    log: stack,
  };
}
