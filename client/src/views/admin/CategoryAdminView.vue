<script setup lang="ts">
import { computed, ref } from 'vue';

import {
  createCategory,
  deleteCategory,
  moveCategoryPosts,
  reorderCategories,
  updateCategory,
} from '@/api/admin';
import { isApiError } from '@/api/client';
import type { Category, Role } from '@/api/types';
import { useNotify } from '@/composables/notify';
import { useCategoriesStore } from '@/stores/categories';

/**
 * 카테고리 관리 화면(04-screens §4 admin/CategoryAdminView, FR-CAT-02~06).
 * 트리는 `categories` 스토어에서 읽고, 값을 바꾼 뒤에는 반드시 `load(true)`로 다시 읽는다(화면 기준은 서버 값).
 * 깊이는 최대 2단계이므로 최상위 행에만 [하위 추가]가 있다(FR-CAT-02의 "하위의 하위는 만들 수 없다").
 */

/** FR-CAT-02의 이름 길이(서버 `routes/admin.ts`의 `nameSchema`와 같은 값·문구). */
const MAX_NAME_LENGTH = 30;
const NAME_LENGTH_MESSAGE = '카테고리 이름은 1~30자여야 합니다.';

/** 순서를 정하는 행. `depth`는 들여쓰기, `index`/`count`는 형제 안의 위치([위로][아래로] 잠금 기준). */
type Row = { category: Category; parentId: number | null; depth: 0 | 1; index: number; count: number };

const notify = useNotify();
const categories = useCategoriesStore();

const loading = ref(false);
const busy = ref(false);

/** 추가·수정 대화상자(04-screens §4: 이름, 쓰기 권한). */
type Mode = 'create-top' | 'create-child' | 'edit';
const formDialog = ref(false);
const mode = ref<Mode>('create-top');
/** 수정 대상(추가일 때는 null). */
const editing = ref<Category | null>(null);
/** 하위 추가의 상위(최상위 추가일 때는 null). */
const parent = ref<Category | null>(null);
const nameInput = ref('');
const roleInput = ref<Role>('user');
const formError = ref('');
const nameError = ref('');

/** 삭제 409으로 여는 [글 일괄 이동] 대화상자(FR-CAT-05·FR-CAT-06). */
const moveDialog = ref(false);
const moveSource = ref<Category | null>(null);
const moveTargetId = ref<number | null>(null);
const moveError = ref('');

const roleItems: { value: Role; title: string }[] = [
  { value: 'user', title: '회원' },
  { value: 'admin', title: '관리자' },
];

function roleLabel(role: Role): string {
  return role === 'admin' ? '관리자' : '회원';
}

/** 트리 순서(최상위 → 그 하위)로 그대로 펼친다(FR-CAT-01). `index`는 형제 안의 순번이다. */
const rows = computed<Row[]>(() => {
  const out: Row[] = [];
  const tree = categories.tree;
  tree.forEach((top, index) => {
    out.push({ category: top, parentId: null, depth: 0, index, count: tree.length });
    const children = top.children;
    children.forEach((child, childIndex) => {
      out.push({ category: child, parentId: top.id, depth: 1, index: childIndex, count: children.length });
    });
  });
  return out;
});

const formTitle = computed(() => {
  if (mode.value === 'edit') return '카테고리 수정';
  return mode.value === 'create-child' ? '하위 카테고리 추가' : '최상위 카테고리 추가';
});

/** [글 일괄 이동]의 선택지: 옮기는 대상 카테고리를 뺀 나머지(서버도 자기 자신으로 옮기는 것을 400으로 거른다). */
const moveTargetItems = computed(() =>
  categories.ordered
    .filter((category) => category.id !== moveSource.value?.id)
    .map((category) => ({ value: category.id, title: category.label })),
);

async function reload(): Promise<void> {
  try {
    await categories.load(true);
  } catch {
    notify.error('카테고리를 불러오지 못했습니다.');
  }
}

async function ensureLoaded(): Promise<void> {
  loading.value = true;
  try {
    await categories.load();
  } catch {
    notify.error('카테고리를 불러오지 못했습니다.');
  } finally {
    loading.value = false;
  }
}

void ensureLoaded();

/* -------------------------------------------------------------------------- */
/* FR-CAT-02·FR-CAT-03: 추가·수정                                                              */
/* -------------------------------------------------------------------------- */

function openForm(next: Mode, options: { editing?: Category | null; parent?: Category | null } = {}): void {
  mode.value = next;
  editing.value = options.editing ?? null;
  parent.value = options.parent ?? null;
  nameInput.value = options.editing?.name ?? '';
  roleInput.value = options.editing?.writeRole ?? 'user';
  formError.value = '';
  nameError.value = '';
  formDialog.value = true;
}

function openCreateTop(): void {
  openForm('create-top');
}

/** FR-CAT-02: 하위 추가는 최상위 행에만 버튼이 있다(하위의 하위는 만들 수 없다). */
function openCreateChild(top: Category): void {
  openForm('create-child', { parent: top });
}

function openEdit(category: Category): void {
  openForm('edit', { editing: category });
}

/** FR-CAT-02·FR-CAT-03: 잘못된 요청을 서버에 보내지 않는다(문구는 서버 검증과 같다). */
function validateName(): boolean {
  const trimmed = nameInput.value.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_NAME_LENGTH) {
    nameError.value = NAME_LENGTH_MESSAGE;
    return false;
  }
  nameError.value = '';
  return true;
}

async function onSaveForm(): Promise<void> {
  if (!validateName()) return;
  busy.value = true;
  formError.value = '';
  try {
    if (mode.value === 'edit' && editing.value !== null) {
      // FR-CAT-03: 이름·쓰기 권한을 바꾼다.
      await updateCategory(editing.value.id, { name: nameInput.value.trim(), writeRole: roleInput.value });
      notify.success('바꿨습니다.');
    } else {
      // FR-CAT-02: 상위(parent)가 있으면 그 하위로 만든다.
      await createCategory({
        name: nameInput.value.trim(),
        parentId: parent.value?.id ?? null,
        writeRole: roleInput.value,
      });
      notify.success('만들었습니다.');
    }
    formDialog.value = false;
    await reload();
  } catch (error) {
    // FR-CAT-02·FR-CAT-03의 이름 중복(409)과 없는 상위(400)는 대화상자를 닫지 않고 그 안에 보인다.
    formError.value = isApiError(error) ? error.message : '저장하지 못했습니다.';
  } finally {
    busy.value = false;
  }
}

/* -------------------------------------------------------------------------- */
/* FR-CAT-04: 같은 상위 안의 순서                                                             */
/* -------------------------------------------------------------------------- */

function siblingsOf(parentId: number | null): Category[] {
  if (parentId === null) return categories.tree;
  return categories.tree.find((category) => category.id === parentId)?.children ?? [];
}

/** FR-CAT-04: 형제 전체 id를 빠짐없이 한 번씩 보내 순서를 다시 정한다(03-api §4). */
async function move(row: Row, delta: -1 | 1): Promise<void> {
  const ids = siblingsOf(row.parentId).map((category) => category.id);
  const from = ids.indexOf(row.category.id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return;

  const next = [...ids];
  const movedId = next[from] as number;
  next[from] = next[to] as number;
  next[to] = movedId;

  busy.value = true;
  try {
    await reorderCategories(row.parentId, next);
    await reload();
  } catch (error) {
    notify.error(isApiError(error) ? error.message : '순서를 바꾸지 못했습니다.');
    // 화면은 서버 값을 따르므로 실패하면 다시 읽는다(손으로 고친 순서가 남지 않는다).
    await reload();
  } finally {
    busy.value = false;
  }
}

/* -------------------------------------------------------------------------- */
/* FR-CAT-05·FR-CAT-06: 삭제와 글 일괄 이동                                                     */
/* -------------------------------------------------------------------------- */

/** FR-CAT-05: 하위나 글(삭제한 글 포함)이 있으면 서버가 409와 이유를 준다 → 그 이유를 보이고 이동을 권한다. */
async function onDelete(category: Category): Promise<void> {
  busy.value = true;
  try {
    await deleteCategory(category.id);
    notify.success('삭제했습니다.');
    await reload();
  } catch (error) {
    if (isApiError(error) && error.status === 409) {
      notify.error(error.message);
      openMoveForm(category);
    } else {
      notify.error(isApiError(error) ? error.message : '삭제하지 못했습니다.');
      await reload();
    }
  } finally {
    busy.value = false;
  }
}

function openMoveForm(category: Category): void {
  moveSource.value = category;
  moveTargetId.value = null;
  moveError.value = '';
  moveDialog.value = true;
}

/** FR-CAT-06: 한 카테고리의 글(삭제한 글 포함)을 한꺼번에 옮기고 그 수를 알려준다. */
async function onMovePosts(): Promise<void> {
  const source = moveSource.value;
  const targetId = moveTargetId.value;
  if (source === null) return;
  if (targetId === null) {
    moveError.value = '대상 카테고리를 선택하세요.';
    return;
  }

  busy.value = true;
  moveError.value = '';
  try {
    const { moved } = await moveCategoryPosts(source.id, targetId);
    notify.success(moved > 0 ? `${moved}개를 옮겼습니다.` : '옮긴 글이 없습니다.');
    moveDialog.value = false;
    await reload();
  } catch (error) {
    moveError.value = isApiError(error) ? error.message : '글을 옮기지 못했습니다.';
    await reload();
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <v-container>
    <h1 class="text-h6 mb-3">카테고리 관리</h1>

    <div v-if="loading" class="d-flex justify-center py-10">
      <v-progress-circular indeterminate :size="28" :width="2" />
    </div>

    <template v-else>
      <!-- FR-CAT-02: 최상위 추가. 이름과 쓰기 권한은 대화상자에서 정한다. -->
      <div class="d-flex align-center flex-wrap ga-3 mb-2">
        <v-btn color="primary" variant="tonal" @click="openCreateTop">최상위 추가</v-btn>
        <p class="text-body-2 text-medium-emphasis mb-0">카테고리는 두 단계까지, 같은 상위 안에서 이름이 겹치면 거부됩니다.</p>
      </div>

      <p v-if="rows.length === 0" class="text-body-2 text-medium-emphasis py-6">등록된 카테고리가 없습니다.</p>

      <!-- FR-CAT-01: 트리 순서(최상위 → 하위)로 그대로 펼친다 -->
      <v-card v-else variant="outlined" rounded class="border-thin category-list">
        <div
          v-for="row in rows"
          :key="row.category.id"
          class="category-row d-flex align-center flex-wrap ga-2 px-3 py-2"
          :class="{ 'category-row-child': row.depth === 1 }"
        >
          <span class="category-name text-body-1">{{ row.category.name }}</span>
          <!-- FR-PERM-05: 쓰기 권한을 행마다 보여 준다 -->
          <v-chip size="x-small" variant="tonal" label :color="row.category.writeRole === 'admin' ? 'info' : 'default'">
            쓰기 권한: {{ roleLabel(row.category.writeRole) }}
          </v-chip>

          <v-spacer />

          <span class="d-flex align-center flex-wrap ga-1">
            <!-- FR-CAT-04: 형제 안에서 앞으로/뒤로. 가장자리에서는 해당 방향이 잠긴다. -->
            <v-btn variant="text" size="small" :disabled="busy || row.index === 0" @click="move(row, -1)">위로</v-btn>
            <v-btn
              variant="text"
              size="small"
              :disabled="busy || row.index >= row.count - 1"
              @click="move(row, 1)"
            >
              아래로
            </v-btn>
            <v-btn variant="text" size="small" @click="openEdit(row.category)">수정</v-btn>
            <!-- FR-CAT-05 -->
            <v-btn variant="text" size="small" color="error" @click="onDelete(row.category)">삭제</v-btn>
            <!-- FR-CAT-02: 하위 추가는 최상위 행에만 있다 -->
            <v-btn v-if="row.depth === 0" variant="text" size="small" @click="openCreateChild(row.category)">
              하위 추가
            </v-btn>
          </span>
        </div>
      </v-card>
    </template>

    <!-- FR-CAT-02·FR-CAT-03: 추가·수정 대화상자(이름, 쓰기 권한) -->
    <v-dialog v-model="formDialog" max-width="460">
      <v-card :title="formTitle">
        <v-card-text>
          <v-alert v-if="formError" color="error" variant="tonal" density="compact" class="mb-3" :text="formError" />
          <p v-if="parent !== null" class="text-body-2 text-medium-emphasis mb-2">상위: {{ parent.name }}</p>
          <v-text-field
            v-model="nameInput"
            label="이름"
            name="categoryName"
            :maxlength="MAX_NAME_LENGTH"
            :counter="MAX_NAME_LENGTH"
            :error-messages="nameError"
            class="mb-2"
            @keyup.enter="onSaveForm"
          />
          <v-select
            v-model="roleInput"
            label="쓰기 권한"
            name="categoryWriteRole"
            :items="roleItems"
            item-title="title"
            item-value="value"
            hint="이 카테고리에 글을 쓸 수 있는 역할"
          />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="busy" @click="formDialog = false">취소</v-btn>
          <v-btn variant="tonal" color="primary" :loading="busy" @click="onSaveForm">저장</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- FR-CAT-05·FR-CAT-06: 삭제가 409이면 이유를 보이고 글 일괄 이동 대화상자를 연다 -->
    <v-dialog v-model="moveDialog" max-width="460">
      <v-card title="글 일괄 이동">
        <v-card-text>
          <v-alert v-if="moveError" color="error" variant="tonal" density="compact" class="mb-3" :text="moveError" />
          <p class="text-body-2 mb-3">
            <b>{{ moveSource?.name }}</b>에 있는 글(삭제한 글 포함)을 다른 카테고리로 한꺼번에 옮깁니다.
            옮긴 뒤 다시 [삭제]를 누르면 카테고리를 삭제할 수 있습니다.
          </p>
          <v-select
            v-model="moveTargetId"
            label="대상 카테고리"
            name="moveTargetCategoryId"
            :items="moveTargetItems"
            item-title="title"
            item-value="value"
            :error-messages="moveError"
          />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="busy" @click="moveDialog = false">취소</v-btn>
          <v-btn variant="tonal" color="primary" :loading="busy" @click="onMovePosts">옮기기</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-container>
</template>

<style scoped>
/* 하위 행은 들여 쓴다(04-screens §4: "최상위마다 하위를 들여 쓴다"). */
.category-row-child {
  padding-left: 40px;
}

.category-row + .category-row {
  border-top: thin solid rgba(var(--v-border-color), var(--v-border-opacity));
}
</style>
