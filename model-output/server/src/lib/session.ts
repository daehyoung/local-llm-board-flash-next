import { createHash, randomBytes } from 'node:crypto';
import type { CookieOptions, Response } from 'express';

import type { Config } from '../config';

/**
 * 로그인 상태(03-api §3, NFR-SEC-02).
 * 쿠키 `sid`에는 랜덤 32바이트 원문(base64url)만 담고, DB에는 그 값의 SHA-256 hex를 저장한다.
 * 저장소가 유출되어도 저장된 값으로는 로그인할 수 없다.
 */

export const SESSION_COOKIE_NAME = 'sid';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** 쿠키에 넣을 토큰 원문. DB에 저장하는 값과 다르다(hashSessionToken의 결과만 저장한다). */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** sessions.id로 쓰는 값: 토큰 원문의 SHA-256 hex(64자). */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** 세션 만료 시각(FR-AUTH-04: SESSION_TTL_DAYS). */
export function sessionExpiresAt(ttlDays: number, from: Date = new Date()): Date {
  return new Date(from.getTime() + ttlDays * DAY_MS);
}

function cookieBase(config: Config): CookieOptions {
  return {
    httpOnly: true, // 브라우저 스크립트가 읽을 수 없다(NFR-SEC-02).
    sameSite: 'lax',
    secure: config.nodeEnv === 'production', // 운영은 https(03-api §3).
    path: '/',
  };
}

/** 세션 쿠키 옵션. maxAge는 DB의 만료 시각과 같은 기준(SESSION_TTL_DAYS)으로 계산한다. */
export function sessionCookieOptions(config: Config): CookieOptions {
  return { ...cookieBase(config), maxAge: config.sessionTtlDays * DAY_MS };
}

export function setSessionCookie(res: Response, token: string, config: Config): void {
  res.cookie(SESSION_COOKIE_NAME, token, sessionCookieOptions(config));
}

export function clearSessionCookie(res: Response, config: Config): void {
  res.clearCookie(SESSION_COOKIE_NAME, cookieBase(config));
}

/** 요청에서 쿠키 토큰 원문을 읽는다. 없거나 문자열이 아니면 null. */
export function readSessionCookie(cookies: Record<string, unknown> | undefined): string | null {
  const token = cookies?.[SESSION_COOKIE_NAME];
  return typeof token === 'string' && token !== '' ? token : null;
}
