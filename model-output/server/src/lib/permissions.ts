import type { Actor, Role } from '../middleware/auth';

/**
 * 권한 규칙을 코드로 옮긴 것(01-permissions §3, 요구사항 §4 권한 규칙표).
 * 순수 함수이고 DB에 접근하지 않는다: 판정에 필요한 값(`authorId`, `writeRole`)만 받는다.
 * `Actor`·`Role` 타입의 home은 `middleware/auth.ts`(docs/decisions.md I-1.3).
 */

/** 쓰기 권한(FR-PERM-05): 회원 카테고리에는 로그인한 누구나, 관리자 카테고리에는 관리자만 글을 쓴다. */
export function canWriteCategory(actor: Actor, category: { writeRole: Role }): boolean {
  if (actor === null) return false;
  return category.writeRole === 'user' || actor.role === 'admin';
}

/** 글 수정은 소유자만(FR-PERM-02). 카테고리의 쓰기 권한은 여기서 판정하지 않는다(수정 후 카테고리로 따로 검사). */
export function canEditPost(actor: Actor, post: { authorId: number }): boolean {
  return actor !== null && actor.id === post.authorId;
}

/** 글 삭제는 소유자 또는 관리자(FR-PERM-03). */
export function canDeletePost(actor: Actor, post: { authorId: number }): boolean {
  return actor !== null && (actor.id === post.authorId || actor.role === 'admin');
}

/** 재분류는 관리자만, 글의 소유와 무관(FR-PERM-04). */
export function canRecategorizePost(actor: Actor): boolean {
  return actor !== null && actor.role === 'admin';
}

/** 상세 응답의 `permissions`(FR-PERM-06). 화면의 버튼은 이 값만 본다. */
export type PostPermissions = { canEdit: boolean; canDelete: boolean; canRecategorize: boolean };

/**
 * `canEdit`은 두 조건을 모두 만족해야 한다: 소유자이고(FR-PERM-02), 그 글이 있는 카테고리의 쓰기 권한이 있다(FR-PERM-05).
 * → 강등된 전 관리자는 쓰기 권한이 관리자였던 카테고리의 자기 글에서 `canEdit = false`(요구사항 §4 마지막 줄).
 */
export function postPermissions(
  actor: Actor,
  post: { authorId: number; category: { writeRole: Role } },
): PostPermissions {
  return {
    canEdit: canEditPost(actor, post) && canWriteCategory(actor, post.category),
    canDelete: canDeletePost(actor, post),
    canRecategorize: canRecategorizePost(actor),
  };
}
