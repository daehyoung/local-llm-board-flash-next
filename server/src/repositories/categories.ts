import type { Queryable } from '../db/tx';

/** categories 저장소(02-data-model §5). API 응답은 camelCase, `children`은 바로 아래 하위만 담는다(FR-CAT-01). */

export type WriteRole = 'user' | 'admin';

/** 03-api §2의 `Category`. 깊이는 최대 2단계(02-data-model §4)이므로 `children`은 한 단계만 채운다. */
export type Category = {
  id: number;
  parentId: number | null;
  name: string;
  sortOrder: number;
  writeRole: WriteRole;
  children: Category[];
};

type CategoryRow = {
  id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
  write_role: WriteRole;
};

const CATEGORY_COLUMNS = 'id, parent_id, name, sort_order, write_role';

/** 형제는 `sort_order` 순(FR-CAT-01). 같은 값이 생기면 id 순으로 안정시킨다. */
const CATEGORY_ORDER = 'order by sort_order, id';

/** `coalesce(parent_id, 0)` 인덱스(02-data-model §3)와 같은 기준으로 최상위를 `null`과 한 덩어리로 본다. */
const SAME_PARENT = 'coalesce(parent_id, 0) = coalesce($1::bigint, 0)';

function mapCategory(row: CategoryRow): Category {
  return {
    id: Number(row.id),
    parentId: row.parent_id === null ? null : Number(row.parent_id),
    name: row.name,
    sortOrder: row.sort_order,
    writeRole: row.write_role,
    children: [],
  };
}

/**
 * 평면 행 목록을 트리로 묶는다. 각 형제 배열은 주어진 행 순서를 그대로 유지하므로
 * 쿼리의 `order by sort_order, id`(FR-CAT-01)가 화면 순서가 된다.
 */
export function buildCategoryTree(rows: CategoryRow[]): Category[] {
  const byId = new Map<number, Category>();
  const mapped = rows.map((row) => {
    const category = mapCategory(row);
    byId.set(category.id, category);
    return category;
  });

  const roots: Category[] = [];
  for (const category of mapped) {
    const parent = category.parentId === null ? undefined : byId.get(category.parentId);
    if (parent === undefined) {
      // 부모 행이 목록에 없으면(이 저장소의 쿼리는 그런 목록을 만들지 않는다) 트리를 잃지 않게 최상위에 둔다.
      roots.push(category);
      continue;
    }
    parent.children.push(category);
  }
  return roots;
}

/** 모든 카테고리를 한 번에 읽어 트리로 돌려준다(FR-CAT-01). */
export async function listCategories(db: Queryable): Promise<Category[]> {
  const all = await db.query(`select ${CATEGORY_COLUMNS} from categories order by sort_order, id`);
  return buildCategoryTree(all.rows as CategoryRow[]);
}

/**
 * 카테고리 하나를 바로 아래 하위와 함께 찾는다. 없으면 null.
 * `children`이 들어 있어서 POST/PATCH 응답도 03-api §2의 `Category` 모양을 유지한다.
 */
export async function findCategory(db: Queryable, id: number): Promise<Category | null> {
  const found = await db.query(`select ${CATEGORY_COLUMNS} from categories where id = $1::bigint`, [id]);
  const row = found.rows[0] as CategoryRow | undefined;
  if (!row) return null;

  const children = await db.query(
    `select ${CATEGORY_COLUMNS} from categories where parent_id = $1::bigint ${CATEGORY_ORDER}`,
    [id],
  );
  return { ...mapCategory(row), children: (children.rows as CategoryRow[]).map(mapCategory) };
}

/** 같은 상위 안의 최댓값 + 1로 넣는다(02-data-model §4). */
export async function createCategory(
  db: Queryable,
  input: { name: string; parentId: number | null; writeRole?: WriteRole },
): Promise<Category> {
  const inserted = await db.query(
    `insert into categories (parent_id, name, write_role, sort_order)
     values (
       $1::bigint,
       $2,
       $3,
       (select coalesce(max(c.sort_order), 0) + 1 from categories c where coalesce(c.parent_id, 0) = coalesce($1::bigint, 0))
     )
     returning ${CATEGORY_COLUMNS}`,
    [input.parentId, input.name, input.writeRole ?? 'user'],
  );
  return mapCategory(inserted.rows[0] as CategoryRow);
}

/** 이름·쓰기 권한을 바꾼다(03-api §4). 바꿀 값이 없거나 id가 없으면 null. */
export async function updateCategory(
  db: Queryable,
  id: number,
  input: { name?: string; writeRole?: WriteRole },
): Promise<Category | null> {
  const sets: string[] = [];
  const values: unknown[] = [];
  if (input.name !== undefined) {
    values.push(input.name);
    sets.push(`name = $${values.length}`);
  }
  if (input.writeRole !== undefined) {
    values.push(input.writeRole);
    sets.push(`write_role = $${values.length}`);
  }
  if (sets.length === 0) return null;
  // 바꾼 값이 아니라 저장 값 기준(00-overview §4). sort_order는 reorderSiblings만 건드린다.
  sets.push('updated_at = now()');
  values.push(id);

  const updated = await db.query(
    `update categories set ${sets.join(', ')} where id = $${values.length}::bigint returning ${CATEGORY_COLUMNS}`,
    values,
  );
  const row = updated.rows[0] as CategoryRow | undefined;
  if (!row) return null;

  const children = await db.query(
    `select ${CATEGORY_COLUMNS} from categories where parent_id = $1::bigint ${CATEGORY_ORDER}`,
    [id],
  );
  return { ...mapCategory(row), children: (children.rows as CategoryRow[]).map(mapCategory) };
}

/** 같은 상위의 형제 순서를 다시 정렬한다(FR-CAT-04). `orderedIds` 순서대로 1부터 넣는다(시드와 같은 1부터). */
export async function reorderSiblings(
  db: Queryable,
  parentId: number | null,
  orderedIds: number[],
): Promise<number> {
  if (orderedIds.length === 0) return 0;
  const reordered = await db.query(
    `update categories c
        set sort_order = x.ord::int
       from (select ord, id
               from unnest($2::bigint[]) with ordinality as ordered_ids(id, ord)) x
      where c.id = x.id::bigint and coalesce(c.parent_id, 0) = coalesce($1::bigint, 0)`,
    [parentId, orderedIds],
  );
  return reordered.rowCount ?? 0;
}

/** 바로 아래 하위 id(FR-POST-01의 하위 포함 필터, FR-CAT-05의 하위 검사). `parentId`가 null이면 최상위 목록. */
export async function childIds(db: Queryable, parentId: number | null): Promise<number[]> {
  const found = await db.query(
    `select id from categories where ${SAME_PARENT} order by sort_order, id`,
    [parentId],
  );
  return (found.rows as { id: string }[]).map((row) => Number(row.id));
}

export async function countChildren(db: Queryable, id: number): Promise<number> {
  const counted = await db.query('select count(*)::int as n from categories where parent_id = $1::bigint', [id]);
  return (counted.rows[0] as { n: number }).n;
}

/** 그 카테고리의 글 수. 삭제한 글도 센다(FR-CAT-05는 삭제한 글이 있어도 삭제를 거부한다). */
export async function countPosts(db: Queryable, categoryId: number): Promise<number> {
  const counted = await db.query('select count(*)::int as n from posts where category_id = $1::bigint', [
    categoryId,
  ]);
  return (counted.rows[0] as { n: number }).n;
}

export async function deleteCategory(db: Queryable, id: number): Promise<void> {
  await db.query('delete from categories where id = $1::bigint', [id]);
}

/**
 * 한 카테고리의 글(삭제힌 글 포함)을 다른 카테고리로 한꺼번에 옮긴다(FR-CAT-06).
 * `category_id`만 바꾸고 `updated_at`은 그대로 둔다(02-data-model §4).
 * 02-data-model §5는 이 함수를 `posts.ts`에 두지만 그 파일은 게시글 작업(I-1.5)의 home이다.
 * 옮기기는 카테고리가 시작하는 작업이고 글 저장을 요구하지 않으므로 여기에 둔다(docs/decisions.md I-1.4).
 */
export async function movePosts(db: Queryable, fromCategoryId: number, toCategoryId: number): Promise<number> {
  const moved = await db.query(
    `update posts set category_id = $2::bigint
      where category_id = $1::bigint
      returning id`,
    [fromCategoryId, toCategoryId],
  );
  return moved.rowCount ?? 0;
}
