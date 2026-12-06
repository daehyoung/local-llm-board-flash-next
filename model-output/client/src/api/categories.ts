import { http } from './client';
import type { Category } from './types';

/** 03-api §4의 카테고리 엔드포인트. 엔드포인트마다 함수 하나(04-screens §1). */

/**
 * 200 `Category[]`(최상위 배열, 각자 `children`은 바로 아래 하위만, 모두 `sortOrder` 순 — FR-CAT-01).
 * 관리자 화면의 추가·수정·순서·삭제(03-api §4의 나머지 행)는 `api/admin.ts`에 둔다(05-plan I-2.4).
 */
export async function listCategories(): Promise<Category[]> {
  const { data } = await http.get<Category[]>('/categories');
  return data;
}
