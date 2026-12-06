import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

import * as categoriesApi from '@/api/categories';
import type { Category, Role, User } from '@/api/types';

/**
 * 카테고리 트리 캐시 한 곳(04-screens §1). 화면은 이 하나만 읽고,
 * 카테고리 관리 화면(I-2.4)이 저장한 뒤에 `load(true)`로 다시 부른다.
 */

/** 트리에서 한 행을 평면으로 뽑은 것. `parentName`이 있으면 하위(2단계, 02-data-model §4). */
export type FlatCategory = {
  id: number;
  name: string;
  parentName: string | null;
  writeRole: Role;
  /** 선택 상자에 보여주는 이름(하위는 "상위 › 하위", 04-screens §4 PostEditView). */
  label: string;
};

/** 트리 순서(최상위 `sortOrder` 순, 그 안에서 하위 `sortOrder` 순 — FR-CAT-01)로 편다. */
function flatten(tree: readonly Category[]): FlatCategory[] {
  const flat: FlatCategory[] = [];
  for (const top of tree) {
    flat.push({ id: top.id, name: top.name, parentName: null, writeRole: top.writeRole, label: top.name });
    for (const child of top.children) {
      flat.push({
        id: child.id,
        name: child.name,
        parentName: top.name,
        writeRole: child.writeRole,
        label: `${top.name} › ${child.name}`,
      });
    }
  }
  return flat;
}

export const useCategoriesStore = defineStore('categories', () => {
  const tree = ref<Category[]>([]);
  /** 한 번이라도 성공적으로 읽었는지. */
  const loaded = ref(false);
  /** 동시에 여러 화면이 불러도 요청을 하나로 합친다(캐시이므로 응답도 하나다). */
  let inflight: Promise<void> | null = null;

  /** 트리를 읽는다. 이미 읽었으면 다시 읽지 않고, `load(true)`는 반드시 다시 읽는다(I-2.4의 저장 뒤 갱신). */
  async function load(force = false): Promise<void> {
    if (loaded.value && !force) return;
    if (inflight !== null && !force) return inflight;

    const promise = (async () => {
      tree.value = await categoriesApi.listCategories();
      loaded.value = true;
    })();
    inflight = promise;
    try {
      await promise;
    } finally {
      if (inflight === promise) inflight = null;
    }
  }

  /** 실패하면 트리를 비운다(다른 회원으로 바뀐 경우 등. 화면은 빈 트리로 그린다). */
  function clear(): void {
    tree.value = [];
    loaded.value = false;
  }

  /** 트리 순서의 평면 목록. */
  const ordered = computed<FlatCategory[]>(() => flatten(tree.value));

  /** id로 즉시 찾는 값(04-screens §1의 `flat`). */
  const flat = computed(() => new Map(ordered.value.map((category) => [category.id, category])));

  /**
   * 이 회원이 글을 쓸 수 있는 카테고리(04-screens §1의 `writable`).
   * 쓰기는 카테고리별 권한(`writeRole`)이므로 상위 권한으로 하위를 묶지 않는다(FR-PERM-05).
   */
  function writable(user: User | null): FlatCategory[] {
    if (user === null) return [];
    if (user.role === 'admin') return ordered.value;
    return ordered.value.filter((category) => category.writeRole === 'user');
  }

  return { tree, loaded, load, clear, ordered, flat, writable };
});
