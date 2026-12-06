import type { RequestHandler } from 'express';

import type { Config } from '../config';
import { AppError } from '../lib/errors';

/**
 * 사이트 간 요청 위조(NFR-SEC-03, 01-permissions §4).
 * 변경 요청(POST/PUT/PATCH/DELETE)의 `Origin`이 설정 값 `appOrigin`과 다르거나 없으면 403.
 * 값이 없는 요청은 출처를 확인할 수 없으므로 거부한다(브라우저는 변경 요청에 Origin을 보낸다).
 * Vite 개발 서버의 프록시는 브라우저의 Origin(`http://localhost:5173`)을 그대로 넘긴다.
 */
const CHANGE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** 비교 기준을 하나로 만든다(꼬리 슬래시·기본 포트 같은 표기 차이는 같은 출처로 본다). */
function normalizeOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function requireOrigin(config: Config): RequestHandler {
  const expected = normalizeOrigin(config.appOrigin);
  return (req, _res, next) => {
    if (!CHANGE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }
    const sent = req.get('origin');
    const actual = sent === undefined ? null : normalizeOrigin(sent);
    if (actual === null || expected === null || actual !== expected) {
      throw new AppError(403, 'FORBIDDEN', '다른 사이트에서 보낸 요청은 처리하지 않습니다.');
    }
    next();
  };
}
