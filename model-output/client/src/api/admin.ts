import { http } from './client';
import type { Category, Page, PostDetail, Role, User, UserStatus } from './types';

/**
 * 관리자 엔드포인트(03-api §4의 카테고리 관리·§5의 재분류·§7의 사용자 관리).
 * 경로는 모두 `/admin`으로 시작하므로 회원은 403, 비회원은 401(ApiError)이 된다(01-permissions §2).
 * 카테고리를 **읽는** 요청(누구나 보는 트리)은 `api/categories.ts`에 둔다 — 화면이 같이 쓰는 값이기 때문이다.
 */

/** FR-ADM-01의 회원 목록 검색어 상한(서버 `routes/admin.ts`의 `userQuerySchema`과 같은 값). */
export const MAX_USER_QUERY_LENGTH = 100;

/** 03-api §4의 카테고리 추가 요청. `parentId`가 없으면 최상위, `writeRole` 기본값은 회원(서버 기본값과 같다). */
export type CategoryCreateInput = { name: string; parentId?: number | null; writeRole?: Role };
/** 03-api §4의 카테고리 수정 요청(하나 이상). */
export type CategoryUpdateInput = { name?: string; writeRole?: Role };
/** 03-api §7의 사용자 변경 요청(하나 이상). */
export type UserUpdateInput = { role?: Role; status?: UserStatus };
/** 03-api §7의 회원 목록 쿼리. 페이지 기준(§1)은 글 목록과 같다. */
export type UserListQuery = { q?: string; page?: number; size?: number };

/** FR-CAT-02: 201 `Category`. 없는 상위는 400, 같은 상위의 이름 중복은 409, 하위의 하위는 400(ApiError). */
export async function createCategory(input: CategoryCreateInput): Promise<Category> {
  const { data } = await http.post<Category>('/admin/categories', input);
  return data;
}

/** FR-CAT-03: 200 `Category`. 없는 id는 404, 이름 중복은 409, 바꿀 값이 없으면 400(ApiError). */
export async function updateCategory(id: number, input: CategoryUpdateInput): Promise<Category> {
  const { data } = await http.patch<Category>(`/admin/categories/${id}`, input);
  return data;
}

/**
 * FR-CAT-04: 204. 같은 상위의 자식 id를 **빠짐없이 한 번씩** 담아야 한다(집합이 다르면 400 — 03-api §4).
 * `parentId`가 없으면 최상위 순서다.
 */
export async function reorderCategories(parentId: number | null, orderedIds: number[]): Promise<void> {
  await http.put('/admin/categories/order', { parentId, orderedIds });
}

/** FR-CAT-05: 204. 하위 카테고리나 글(삭제한 글 포함)이 있으면 409와 이유 문구(ApiError). */
export async function deleteCategory(id: number): Promise<void> {
  await http.delete(`/admin/categories/${id}`);
}

/** FR-CAT-06: 200 `{ moved }`. 옮긴 글 수를 돌려준다. 자기 자신으로 옮기려는 것은 400(ApiError). */
export async function moveCategoryPosts(id: number, targetCategoryId: number): Promise<{ moved: number }> {
  const { data } = await http.post<{ moved: number }>(`/admin/categories/${id}/move-posts`, { targetCategoryId });
  return data;
}

/** FR-PERM-04: 200 `PostDetail`(`updatedAt` 그대로 — FR-PERM-04). 경로를 `/admin`으로 시작하므로 관리자만 통과한다. */
export async function recategorizePost(id: number, categoryId: number): Promise<PostDetail> {
  const { data } = await http.patch<PostDetail>(`/admin/posts/${id}/category`, { categoryId });
  return data;
}

/** FR-ADM-01: 200 페이지 `User`(가입일 최신순). `q`는 이메일·표시 이름 부분 일치. */
export async function listUsers(query: UserListQuery): Promise<Page<User>> {
  const { data } = await http.get<Page<User>>('/admin/users', { params: definedOnly(query) });
  return data;
}

/**
 * FR-ADM-02·FR-ADM-03: 200 `User`. 마지막 활성 관리자를 강등·비활성화하거나 자기 계정을 비활성화하면 409,
 * 없는 id는 404, 바꿀 값이 없으면 400(ApiError). 비활성화하면 그 회원의 로그인 상태도 서버에서 사라진다.
 */
export async function updateUser(id: number, input: UserUpdateInput): Promise<User> {
  const { data } = await http.patch<User>(`/admin/users/${id}`, input);
  return data;
}

/** axios는 `undefined`를 쿼리로 넘기지 않지만, 빈 문자열은 `?q=`가 되므로 여기서 함께 뺀다(`api/posts.ts`와 같다). */
function definedOnly(query: UserListQuery): UserListQuery {
  const params: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params[key] = value;
  }
  return params as UserListQuery;
}
