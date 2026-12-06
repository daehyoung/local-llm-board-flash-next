<script setup lang="ts">
import { computed, ref } from 'vue';

import { MAX_USER_QUERY_LENGTH, listUsers, updateUser } from '@/api/admin';
import { isApiError } from '@/api/client';
import type { Page, Role, User, UserStatus } from '@/api/types';
import { useNotify } from '@/composables/notify';
import { formatKst } from '@/utils/date';

/**
 * 사용자 관리 화면(04-screens §4 admin/UserAdminView, FR-ADM-01~04).
 * FR-ADM-01: 이메일·표시 이름으로 검색하고 역할·상태·가입일을 함께 본다(가입일 최신순은 서버 순서).
 * FR-ADM-02·FR-ADM-03: 상자나 스위치를 바꾸면 **그 자리에서** PATCH한다. FR-ADM-04의 409(마지막 관리자 보호·
 * 자기 계정 비활성화)은 서버 문구를 보이고 그 행의 값을 서버 값으로 되돌린다.
 */

const notify = useNotify();

const roleItems: { value: Role; title: string }[] = [
  { value: 'user', title: '회원' },
  { value: 'admin', title: '관리자' },
];

const result = ref<Page<User> | null>(null);
/** 화면이 편집하는 행 값(역할·상태). 서버가 준 값으로 시작하고 PATCH 응답으로 고친다. */
const rows = ref<User[]>([]);
const loading = ref(false);
const busy = ref(false);
const errorMessage = ref('');

const query = ref('');
const page = ref(1);
/** 조건을 빠르게 바꾸면 이전 요청이 나중에 답할 수 있다. 마지막 요청만 화면에 반영한다(`PostListView`와 같다). */
let lastRequest = 0;

const pageCount = computed(() => {
  const data = result.value;
  if (data === null || data.size < 1) return 1;
  return Math.max(1, Math.ceil(data.total / data.size));
});

async function load(): Promise<void> {
  const request = ++lastRequest;
  loading.value = true;
  errorMessage.value = '';
  try {
    const trimmed = query.value.trim();
    const data = await listUsers({
      q: trimmed === '' ? undefined : trimmed,
      page: page.value,
    });
    if (request !== lastRequest) return;
    result.value = data;
    rows.value = data.items;
  } catch (error) {
    if (request !== lastRequest) return;
    result.value = null;
    rows.value = [];
    errorMessage.value = isApiError(error) ? error.message : '회원 목록을 불러오지 못했습니다.';
  } finally {
    if (request === lastRequest) loading.value = false;
  }
}

/** FR-ADM-01: 검색어를 바꾸면 첫 페이지로 되돌린다. */
function onSearch(): void {
  page.value = 1;
  void load();
}

function onPage(next: number): void {
  page.value = next;
  void load();
}

function indexOfRow(id: number): number {
  return rows.value.findIndex((row) => row.id === id);
}

function rowError(error: unknown, fallback: string): string {
  return isApiError(error) ? error.message : fallback;
}

/** FR-ADM-02: 역할을 바꾼다. 409(마지막 활성 관리자 강등)이면 서버 문구를 보이고 값을 되돌린다. */
async function onRole(target: User, next: unknown): Promise<void> {
  const index = indexOfRow(target.id);
  const role = next as Role;
  // 상에서 선택지는 두 개뿐이지만, 없는 값을 받으면 요청을 보내지 않는다(03-api §7).
  if (index < 0 || rows.value[index] === undefined) return;
  if ((role !== 'user' && role !== 'admin') || role === rows.value[index].role) return;

  const before = { ...rows.value[index] };
  rows.value[index].role = role;
  busy.value = true;
  try {
    rows.value[index] = await updateUser(target.id, { role });
    notify.success('역할을 바꿨습니다.');
  } catch (error) {
    rows.value[index] = before;
    notify.error(rowError(error, '역할을 바꾸지 못했습니다.'));
  } finally {
    busy.value = false;
  }
}

/** FR-ADM-03: 계정을 비활성화하면 그 회원의 로그인 상태도 서버에서 사라진다. 409는 FR-ADM-04(자기 계정·마지막 관리자). */
async function onStatus(target: User, next: unknown): Promise<void> {
  const index = indexOfRow(target.id);
  if (index < 0 || rows.value[index] === undefined || typeof next !== 'boolean') return;

  const status: UserStatus = next ? 'active' : 'disabled';
  if (status === rows.value[index].status) return;

  const before = { ...rows.value[index] };
  rows.value[index].status = status;
  busy.value = true;
  try {
    rows.value[index] = await updateUser(target.id, { status });
    notify.success(status === 'disabled' ? '계정을 비활성화했습니다.' : '계정을 활성화했습니다.');
  } catch (error) {
    // FR-ADM-04: 서버가 거부하면 스위치를 원래 자리로 되돌린다.
    rows.value[index] = before;
    notify.error(rowError(error, '계정 상태를 바꾸지 못했습니다.'));
  } finally {
    busy.value = false;
  }
}

void load();
</script>

<template>
  <v-container>
    <h1 class="text-h6 mb-3">사용자 관리</h1>

    <!-- FR-ADM-01: 이메일·표시 이름으로 검색 -->
    <form novalidate class="d-flex align-center flex-wrap ga-2 mb-3" @submit.prevent="onSearch">
      <v-text-field
        v-model="query"
        label="검색어"
        name="q"
        density="compact"
        hide-details="auto"
        :maxlength="MAX_USER_QUERY_LENGTH"
        class="user-search"
      />
      <v-btn type="submit" color="primary" variant="tonal" :loading="loading">검색</v-btn>
    </form>

    <v-alert v-if="errorMessage" color="error" variant="tonal" density="compact" class="mb-4" :text="errorMessage" />

    <template v-else>
      <p class="user-total text-body-2 text-medium-emphasis mb-2">회원 {{ result?.total ?? 0 }}명</p>

      <!-- 360px에서는 표가 넓으므로 이 칸 안에서만 가로로 스크롤한다(NFR-UX-02 — 문서가 넘치지 않는다) -->
      <div class="user-table-wrap">
        <v-table class="user-table" density="compact">
          <thead>
            <tr>
              <th class="text-left">이메일</th>
              <th class="text-left">표시 이름</th>
              <th class="text-left">역할</th>
              <th class="text-left">상태</th>
              <th class="text-left">가입일</th>
            </tr>
          </thead>
          <tbody>
            <!-- FR-ADM-01: 역할·상태·가입일을 한 행에 함께 보인다 -->
            <tr v-for="user in rows" :key="user.id" class="user-row">
              <td class="user-email">{{ user.email }}</td>
              <td>{{ user.displayName }}</td>
              <td>
                <!-- FR-ADM-02: 바꾸면 즉시 PATCH -->
                <v-select
                  :model-value="user.role"
                  label="역할"
                  :items="roleItems"
                  item-title="title"
                  item-value="value"
                  density="compact"
                  hide-details
                  :disabled="busy"
                  class="user-role"
                  @update:model-value="onRole(user, $event)"
                />
              </td>
              <td>
                <!-- FR-ADM-03: 비활성화·다시 활성화 -->
                <v-switch
                  :model-value="user.status === 'active'"
                  label="활성"
                  color="success"
                  density="compact"
                  hide-details
                  :disabled="busy"
                  class="user-status"
                  @update:model-value="onStatus(user, $event)"
                />
              </td>
              <td class="user-created text-no-wrap">{{ formatKst(user.createdAt) }}</td>
            </tr>
          </tbody>
        </v-table>
      </div>

      <p v-if="!loading && rows.length === 0" class="text-body-2 text-medium-emphasis py-4">해당하는 회원이 없습니다.</p>

      <div v-if="pageCount > 1" class="d-flex justify-center mt-4">
        <v-pagination
          :model-value="page"
          :length="pageCount"
          :total-visible="5"
          density="comfortable"
          @update:model-value="onPage"
        />
      </div>
    </template>
  </v-container>
</template>

<style scoped>
.user-search {
  flex: 1 1 240px;
  max-width: 420px;
}

.user-table-wrap {
  overflow-x: auto;
}

/* 열 다섯 개(선택·스위치 포함)를 360px에 다 넣으면 읽을 수 없다. 표는 최소 폭을 유지하고 이 칸 안에서 스크롤한다. */
.user-table-wrap :deep(.v-table table) {
  min-width: 640px;
}

.user-email {
  word-break: break-all;
}
</style>
