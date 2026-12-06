# 01. 권한 구현

권한 규칙 자체는 `docs/requirements.md` §4 권한 규칙표가 기준이다. 이 문서는 그것을 코드로 옮기는 방법이다.

## 1. 역할 판정
| 역할 | 조건 |
|---|---|
| 비회원 (`actor = null`) | 쿠키 `sid`가 없거나, 세션이 없거나 만료됐거나, 사용자가 `disabled` |
| 회원 | `users.role = 'user'`, `status = 'active'` |
| 관리자 | `users.role = 'admin'`, `status = 'active'` |

## 2. 거부 결과 → HTTP
| 요구사항의 거부 결과 | HTTP | code |
|---|---|---|
| 로그인 필요 | 401 | `UNAUTHENTICATED` |
| 권한 없음 | 403 | `FORBIDDEN` |
| 없음 (없거나 삭제된 글·카테고리·사용자) | 404 | `NOT_FOUND` |
| 마지막 활성 관리자 보호, 자기 자신 비활성화 | 409 | `CONFLICT` |

## 3. 권한 함수 (`server/src/lib/permissions.ts` — 순수 함수, DB 접근 없음)
```ts
export type Role = 'user' | 'admin'
export type Actor = { id: number; role: Role } | null       // null = 비회원

export function canWriteCategory(actor: Actor, category: { writeRole: Role }): boolean
// actor !== null && (category.writeRole === 'user' || actor.role === 'admin')

export function canEditPost(actor: Actor, post: { authorId: number }): boolean
// actor !== null && actor.id === post.authorId
// (카테고리 쓰기 권한은 라우트에서 canWriteCategory로 따로 검사한다: 수정 후 카테고리 기준, FR-PERM-05)

export function canDeletePost(actor: Actor, post: { authorId: number }): boolean
// actor !== null && (actor.id === post.authorId || actor.role === 'admin')

export function canRecategorizePost(actor: Actor): boolean
// actor !== null && actor.role === 'admin'

export function postPermissions(actor: Actor, post: { authorId: number; category: { writeRole: Role } }):
  { canEdit: boolean; canDelete: boolean; canRecategorize: boolean }
// canEdit = canEditPost(actor, post) && canWriteCategory(actor, post.category)
// → 강등된 전 관리자는 "관리자" 쓰기 권한 카테고리의 자기 글에서 canEdit = false (요구사항 §4 마지막 줄)
```

첨부 파일(요구사항 §4의 "첨부 파일 추가·삭제"·"첨부 파일 내려받기" 행, 2026-10-26 추가):
- 추가·삭제는 `postPermissions(actor, post).canEdit`와 같다(소유자 + 그 글 카테고리의 쓰기 권한 — 강등 규칙 포함).
- 내려받기는 글 보기와 같다(누구나, 없거나 삭제한 글은 404).
- 새 권한 함수나 `permissions` 필드를 만들지 않는다. 화면은 `canEdit`로 첨부 영역을 보인다.

## 4. 미들웨어 (`server/src/middleware/`)
- `auth.ts`
  - `loadActor`: 모든 `/api` 요청에서 쿠키 `sid`를 읽어 `sha256(token)`으로 세션을 찾고(만료 제외, 사용자 조인), `status = 'active'`면
    `req.actor = { id, role }`, 아니면 `null`.
  - `requireAuth`: `req.actor === null`이면 401.
  - `requireAdmin`: 비회원이면 401, `role !== 'admin'`이면 403.
  - 타입: `declare global { namespace Express { interface Request { actor: Actor } } }`
- `origin.ts` (NFR-SEC-03): POST/PUT/PATCH/DELETE 요청의 `Origin` 헤더가 `config.appOrigin`과 다르거나 없으면 403 `FORBIDDEN`.
  Vite 개발 서버의 프록시는 브라우저의 `Origin`(`http://localhost:5173`)을 그대로 넘긴다.

## 5. 클라이언트
- 글 화면의 버튼은 글 상세 응답의 `permissions`로만 정한다. 클라이언트에서 권한을 다시 계산하지 않는다(FR-PERM-06).
- 관리자 메뉴와 라우터 가드 `meta.requiresAdmin`은 `auth.user?.role === 'admin'`으로 판단한다.
- 화면에서 숨기는 것은 편의일 뿐이고, 보호는 서버가 한다.

## 6. 테스트 (NFR-QA-01)
`test/posts.test.ts`, `test/categories.test.ts`, `test/admin.test.ts`, `test/attachments.test.ts`에서 요구사항 §4 표의 **모든 칸**을 한 테스트씩 확인한다.
테스트 이름 예: `it('FR-PERM-02 관리자는 남의 글을 수정할 수 없다 (403)', ...)`
