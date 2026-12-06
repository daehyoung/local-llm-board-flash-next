import { z } from 'zod';

import { parseReservedAccountNames } from './lib/reservedNames';

/** FR-ATT-03의 기본 한도(00-overview §6). 환경 변수가 없으면 이 값을 쓴다. */
export const DEFAULT_ATTACHMENT_MAX_BYTES = 10_485_760; // 10MB
export const DEFAULT_ATTACHMENT_MAX_COUNT = 5;

/**
 * 환경 변수로 받는 양의 정수. `APP_ORIGIN`과 같은 약속으로 **빈 값은 없는 값**과 같이 두고, 형식이 틀리면 기동을 멈춘다.
 */
function optionalInt(name: string, fallback: number) {
  return z
    .string()
    .optional()
    .transform((v) => (v === '' ? undefined : v))
    .pipe(z.coerce.number().int().positive(`${name}는 양의 정수여야 합니다.`).default(fallback));
}

/** 00-overview §6의 환경 변수. 이 표에 없는 이름은 읽지 않는다. */
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  // `.env.example`의 규칙대로 **빈 값은 없는 값**과 같이 둔다(PG*·ADMIN_*와 같은 약속).
  APP_ORIGIN: z
    .string()
    .optional()
    .transform((v) => (v === '' ? undefined : v))
    .refine((v) => v === undefined || /^https?:\/\/.+/.test(v), { message: 'http:// 또는 https://로 시작해야 합니다.' }),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  // 첨부 파일 한도(FR-ATT-03). 값이 없으면 기본값(10MB·5개). 0이나 음수는 기동이 실패한다.
  ATTACHMENT_MAX_BYTES: optionalInt('ATTACHMENT_MAX_BYTES', DEFAULT_ATTACHMENT_MAX_BYTES),
  ATTACHMENT_MAX_COUNT: optionalInt('ATTACHMENT_MAX_COUNT', DEFAULT_ATTACHMENT_MAX_COUNT),
  // 가입 금지 이름(FR-AUTH-06). **이름이 없으면** 기본 목록 8개, **빈 문자열이면** 빈 목록(00-overview §6). 값은 쉼표로 구분한다.
  RESERVED_ACCOUNT_NAMES: z.string().optional(),
  TEST_PGDATABASE: z
    .string()
    .regex(/^[A-Za-z0-9_]+$/, 'DB 이름은 영문자·숫자·밑줄만 쓸 수 있습니다.')
    .optional(),
});

export type NodeEnv = 'development' | 'production' | 'test';

export type Config = {
  nodeEnv: NodeEnv;
  port: number;
  /** 변경 요청의 Origin 검사 기준(NFR-SEC-03). */
  appOrigin: string;
  /** 세션 수리 일수(FR-AUTH-04). */
  sessionTtlDays: number;
  /** 테스트용 DB 이름(00-overview §7). */
  testPgDatabase: string;
  /** 첨부 파일 하나의 최대 크기(FR-ATT-03). */
  attachmentMaxBytes: number;
  /** 글 하나의 최대 첨부 수(FR-ATT-03). */
  attachmentMaxCount: number;
  /** 회원가입에서 막는 표시 이름·이메일 아이디(FR-AUTH-06). `normalizeName`한 값으로만 있다. */
  reservedAccountNames: string[];
};

export const DEFAULT_TEST_PGDATABASE = 'board_test';

/**
 * `server/.env`를 process.env에 읽힌다. 파일이 없으면 무시한다(00-overview §6).
 * 이미 설정된 환경 변수는 파일 값이 덮지 않는다(process.loadEnvFile의 동작).
 */
export function loadEnvFile(path = '.env'): void {
  try {
    process.loadEnvFile(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw err;
  }
}

/** 값이 없거나 형식이 틀리면 기동을 멈춘다(기본값으로 덮는 것보다 설치가 먼저 실패하는 편이 낫다). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.parse(env);
  const production = parsed.NODE_ENV === 'production';
  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    // 운영 모드 기본 Origin은 서버 자신의 주소로 한다(PORT를 바꾸면 따라 간다). `server/.env`에 값이 있으면 그 값이 우선이다(00-overview §6).
    appOrigin: parsed.APP_ORIGIN ?? (production ? `http://localhost:${parsed.PORT}` : 'http://localhost:5173'),
    sessionTtlDays: parsed.SESSION_TTL_DAYS,
    testPgDatabase: parsed.TEST_PGDATABASE ?? DEFAULT_TEST_PGDATABASE,
    attachmentMaxBytes: parsed.ATTACHMENT_MAX_BYTES,
    attachmentMaxCount: parsed.ATTACHMENT_MAX_COUNT,
    reservedAccountNames: parseReservedAccountNames(parsed.RESERVED_ACCOUNT_NAMES),
  };
}
