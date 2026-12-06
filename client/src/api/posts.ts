import { http } from './client';
import type { Page, PostDetail, PostSummary } from './types';

/** 03-api §5의 게시글 엔드포인트. 목록·검색(§6)과 상세·삭제는 I-2.2에서, 작성·수정은 여기서 추가한다. */

/** 03-api §6의 `field`(검색 대상). */
export type SearchField = 'all' | 'title' | 'author';
/** 03-api §6의 `sort`(정렬). */
export type SearchSort = 'latest' | 'relevance';

/** FR-SRCH-01: 검색어는 100자까지(서버 `routes/posts.ts`의 검증과 같은 값). */
export const MAX_Q_LENGTH = 100;
/** FR-POST-07: 제목 1~200자, 본문 1~100,000자(서버 `routes/posts.ts`의 검증과 같은 값). */
export const MAX_TITLE_LENGTH = 200;
export const MAX_BODY_LENGTH = 100_000;
/** 서버 검증 문구와 같은 화면 문구(FR-POST-07). 화면이 미리 막을 때 쓴다. */
export const TITLE_LENGTH_MESSAGE = '제목은 1~200자여야 합니다.';
export const BODY_LENGTH_MESSAGE = '본문은 1~100,000자여야 합니다.';

/** 03-api §6의 목록·검색 파라미터. 값이 없는 항목은 URL에 넣지 않는다(서버 기본값). */
export type PostListQuery = {
  q?: string;
  field?: SearchField;
  categoryId?: number;
  from?: string;
  to?: string;
  sort?: SearchSort;
  page?: number;
  /** 화면에는 페이지 크기 선택이 없다(FR-POST-01은 20개씩). 서버 기본값을 쓴다. */
  size?: number;
};

/**
 * 화면이 URL 쿼리에서 읽고 URL 쿼리에 쓰는 검색 조건(04-screens §4 PostListView).
 * `PostListQuery`와 달리 값이 채워진 형태다(URL에 없는 항목은 아래 기본값).
 */
export type PostFilters = {
  q: string;
  field: SearchField;
  categoryId: number | null;
  from: string;
  to: string;
  sort: SearchSort;
  page: number;
};

/** 검색 입력 칸이 다루는 조건. `categoryId`는 카테고리 트리, `page`는 아래쪽 페이지 달력이 정한다. */
export type PostSearchDraft = Omit<PostFilters, 'categoryId' | 'page'>;

/** URL에 아무것도 없을 때의 검색 조건(03-api §6의 기본 열). */
export const DEFAULT_POST_FILTERS: PostFilters = {
  q: '',
  field: 'all',
  categoryId: null,
  from: '',
  to: '',
  sort: 'latest',
  page: 1,
};

/** 03-api §5의 작성 요청 본문. */
export type PostCreateInput = { categoryId: number; title: string; bodyMd: string };

/** 03-api §5의 수정 요청 본문(하나 이상). 화면은 세 값을 한 번에 보낸다. */
export type PostUpdateInput = Partial<PostCreateInput>;

/** 200 페이지 `PostSummary`(FR-POST-01, FR-SRCH-01~06). 잘못된 값은 서버가 400(ApiError)으로 답한다. */
export async function listPosts(query: PostListQuery): Promise<Page<PostSummary>> {
  const { data } = await http.get<Page<PostSummary>>('/posts', { params: definedOnly(query) });
  return data;
}

/** 200 `PostDetail`. 없거나 삭제된 글은 404(ApiError)이 된다(FR-POST-02, FR-POST-06). */
export async function getPost(id: number): Promise<PostDetail> {
  const { data } = await http.get<PostDetail>(`/posts/${id}`);
  return data;
}

/** FR-POST-03: 201 `PostDetail`. 쓰기 권한이 없는 카테고리는 403, 없는 카테고리는 404(ApiError). */
export async function createPost(input: PostCreateInput): Promise<PostDetail> {
  const { data } = await http.post<PostDetail>('/posts', input);
  return data;
}

/** FR-POST-05: 200 `PostDetail`(`updatedAt` 갱신). 소유자가 아니면 403(ApiError). */
export async function updatePost(id: number, input: PostUpdateInput): Promise<PostDetail> {
  const { data } = await http.patch<PostDetail>(`/posts/${id}`, input);
  return data;
}

/** 204. 삭제된 행은 남고 그 뒤 목록·검색·상세에서 사라진다(FR-POST-06). */
export async function deletePost(id: number): Promise<void> {
  await http.delete(`/posts/${id}`);
}

/** axios는 `undefined`도 쿼리로 넘기지 않지만, 빈 문자열은 `?q=`가 되므로 여기서 함께 뺀다. */
function definedOnly(query: PostListQuery): PostListQuery {
  const params: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params[key] = value;
  }
  return params as PostListQuery;
}
