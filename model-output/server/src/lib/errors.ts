/** 03-api §1의 오류 응답 `{ "error": { "code", "message", "details"? } }`에 쓰는 값. */
export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'INTERNAL';

/** details 항목. NFR-SEC-06: 어느 항목이 왜 틀렸는지 알려 준다. */
export type ErrorDetail = { path: string; message: string };

export type ErrorBody = { error: { code: ErrorCode; message: string; details?: ErrorDetail[] } };

/**
 * 라우트·저장소에서 던지는 오류. Express 5는 async 핸들러의 예외를 에러 미들웨어로 넘긴다.
 * status와 code는 03-api §1 표를 따른다.
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: ErrorDetail[],
  ) {
    super(message);
    this.name = 'AppError';
  }

  toBody(): ErrorBody {
    return errorBody(this.code, this.message, this.details);
  }
}

/**
 * unique 인덱스 위반(23505). 02-data-model §4는 이 오류를 잡아 409로 바꾸라고 정한다.
 * 저장이 아니라 라우트가 HTTP 코드로 번역하므로 판정만 여기 둔다(인증·카테고리가 같이 쓴다).
 */
export function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string }).code === '23505';
}

export function errorBody(code: ErrorCode, message: string, details?: ErrorDetail[]): ErrorBody {
  return details && details.length > 0
    ? { error: { code, message, details } }
    : { error: { code, message } };
}
