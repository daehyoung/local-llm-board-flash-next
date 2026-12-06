import axios from 'axios';
import type { ApiErrorBody, ApiErrorDetail } from './types';

/**
 * 서버 오류 응답(03-api §1)을 화면에서 쓰기 쉬운 형태로 고른 것.
 * status는 HTTP 상태 코드이고, 네트워크가 끊긴 것은 0이다.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: ApiErrorDetail[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** 401을 받았을 때 실행할 콜백. main.ts에서 auth 스토어를 붙인다(04-screens §1). */
let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler;
}

/** 모든 API 함수가 쓰는 axios 인스턴스. 경로는 `/api`로 시작한다(03-api §1). */
export const http = axios.create({ baseURL: '/api' });

http.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    const apiError = toApiError(error);
    // 401이면 로그인 상태를 끊는다(04-screens §1).
    if (apiError.status === 401) onUnauthorized?.();
    return Promise.reject(apiError);
  },
);

function toApiError(error: unknown): ApiError {
  if (!axios.isAxiosError(error)) {
    return new ApiError(0, 'INTERNAL', error instanceof Error ? error.message : '알 수 없는 오류입니다.');
  }
  const response = error.response;
  if (!response) {
    // 서버에 닿지 못한 경우(개발 서버가 죽는 등). 서버 메시지는 없다.
    return new ApiError(0, 'NETWORK', '서버에 연결할 수 없습니다.');
  }
  const body = response.data as ApiErrorBody | undefined;
  const detail = body?.error;
  return new ApiError(
    response.status,
    detail?.code ?? 'INTERNAL',
    detail?.message ?? '요청을 처리하지 못했습니다.',
    detail?.details,
  );
}
