<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';

import { deleteAttachment, getPolicy, uploadAttachment } from '@/api/attachments';
import { isApiError } from '@/api/client';
import {
  BODY_LENGTH_MESSAGE,
  MAX_BODY_LENGTH,
  MAX_TITLE_LENGTH,
  TITLE_LENGTH_MESSAGE,
  createPost,
  getPost,
  updatePost,
} from '@/api/posts';
import type { Attachment, AttachmentPolicy, PostDetail } from '@/api/types';
import MarkdownEditor from '@/components/MarkdownEditor.vue';
import { useNotify } from '@/composables/notify';
import { useAuthStore } from '@/stores/auth';
import { useCategoriesStore } from '@/stores/categories';
import { acceptAttribute, checkCount, checkFile, formatSize } from '@/utils/files';

/**
 * 글 작성·수정 화면(04-screens §4 PostEditView, FR-POST-03~05, FR-POST-07~09, FR-ATT-01~04).
 * `/posts/new`(작성, 쿼리 `categoryId`가 있으면 미리 선택)와 `/posts/:id/edit`(수정)이 같은 화면을 쓴다.
 * 값은 항상 Markdown 원문이고(FR-POST-04), 저장하지 않고 떠나면 확인한다(FR-POST-08).
 */

/** FR-POST-08: 확인 문구(04-screens §4에 정해진 값). */
const LEAVE_MESSAGE = '저장하지 않은 내용이 있습니다. 나갈까요?';

type State = 'loading' | 'ready' | 'not-found';
/** 화면이 다루는 입력 칸의 이름(서버 400의 `details.path`와 같은 이름이다 — NFR-SEC-06). */
type FieldName = 'categoryId' | 'title' | 'bodyMd';
type FieldErrors = Record<FieldName, string[]>;

function emptyErrors(): FieldErrors {
  return { categoryId: [], title: [], bodyMd: [] };
}

const route = useRoute();
const router = useRouter();
const notify = useNotify();
const auth = useAuthStore();
const categories = useCategoriesStore();

const state = ref<State>('loading');
const busy = ref(false);
/** 서버가 준 값과 현재 값이 달라진 상태(FR-POST-08의 확인 기준). */
const saved = ref<{ categoryId: number | null; title: string; body: string }>({
  categoryId: null,
  title: '',
  body: '',
});

const categoryId = ref<number | null>(null);
const title = ref('');
const body = ref('');
const errors = ref<FieldErrors>(emptyErrors());
/** 편집기를 다시 만들 기준(다른 글의 수정 화면으로 넘어갈 때). */
const formKey = ref(0);

/* -------------------------------------------------------------------------- */
/* 첨부 파일(FR-ATT-01~04, 2026-10-26 요구사항 1.1)                            */
/* -------------------------------------------------------------------------- */

/** 서버의 한도·개수·허용 확장자(03-api §9 7번). 이 값으로 화면이 미리 검사하고 안내 문구를 만든다. */
const policy = ref<AttachmentPolicy | null>(null);
/** 서버에 이미 있는 첨부(수정 화면). `getPost`가 준 순서(id 순)를 따른다. */
const attachments = ref<Attachment[]>([]);
/** 작성 화면에서 고른 파일. 글을 저장할 때 함께 올린다(FR-ATT-01). */
const pending = ref<{ key: number; file: File }[]>([]);
const uploading = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
let pendingKey = 0;

/** FR-ATT-04: 숨긴 파일 선택 칸의 `accept`(정책 목록에서 만들고 클라이언트에 목록을 다시 적지 않는다). */
const fileAccept = computed(() => (policy.value === null ? '' : acceptAttribute(policy.value.extensions)));

/** 화면의 첨부 행(서버에 있는 것과 대기 중인 것을 한 목록으로 보인다). */
type AttachmentRow = {
  key: string;
  name: string;
  size: number;
  pending: boolean;
  attachment: Attachment | null;
  file: File | null;
};

const attachmentRows = computed<AttachmentRow[]>(() => [
  ...attachments.value.map((attachment) => ({
    key: `서-${attachment.id}`,
    name: attachment.filename,
    size: attachment.sizeBytes,
    pending: false,
    attachment,
    file: null as File | null,
  })),
  ...pending.value.map((item) => ({
    key: `대${item.key}`,
    name: item.file.name,
    size: item.file.size,
    pending: true,
    attachment: null as Attachment | null,
    file: item.file,
  })),
]);

const isEdit = computed(() => route.name === 'post-edit');
const heading = computed(() => (isEdit.value ? '글 수정' : '글 작성'));

/** `/posts/:id/edit`의 id. 숫자가 아닌 값은 서버에 보내지 않고 없는 글로 답한다. */
const postId = computed<number | null>(() => {
  const raw = Array.isArray(route.params.id) ? route.params.id[0] : route.params.id;
  if (raw === undefined || !/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
});

// FR-POST-08: 본문을 고치지 않아도 **고른 파일만** 있어도 떠날 때 확인한다(FR-ATT-01의 대기 파일).
// 수정 화면의 첨부 추가·삭제는 바로 서버에 반영되므로 dirty에 넣지 않는다(04-screens §4).
const dirty = computed(
  () =>
    categoryId.value !== saved.value.categoryId ||
    title.value !== saved.value.title ||
    body.value !== saved.value.body ||
    pending.value.length > 0,
);

/** FR-POST-03: 고를 수 있는 카테고리는 쓰기 권한이 있는 것만. 하위는 "상위 › 하위"로 표시한다. */
const categoryItems = computed(() =>
  categories.writable(auth.user).map((category) => ({ title: category.label, value: category.id })),
);

function errorOf(field: FieldName): string[] {
  return errors.value[field];
}

function resetInputs(target: { categoryId: number | null; title: string; body: string }): void {
  saved.value = { ...target };
  categoryId.value = target.categoryId;
  title.value = target.title;
  body.value = target.body;
  errors.value = emptyErrors();
}

/** 04-screens §2: `/posts/new?categoryId=3`은 그 카테고리를 미리 선택한다. 쓸 수 없는 카테고리는 무시한다. */
function preselectedCategoryId(): number | null {
  const raw = Array.isArray(route.query.categoryId) ? route.query.categoryId[0] : route.query.categoryId;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return categoryItems.value.some((item) => item.value === id) ? id : null;
}

async function load(): Promise<void> {
  state.value = 'loading';
  formKey.value += 1;
  try {
    await categories.load();
  } catch {
    notify.error('카테고리를 불러오지 못했습니다.');
  }
  await loadPolicy();

  if (!isEdit.value) {
    resetInputs({ categoryId: preselectedCategoryId(), title: '', body: '' });
    attachments.value = [];
    pending.value = [];
    state.value = 'ready';
    return;
  }

  const id = postId.value;
  if (id === null) {
    state.value = 'not-found';
    return;
  }
  try {
    const post = await getPost(id);
    // 04-screens §4: 수정 권한이 없는 글의 수정 화면은 상세로 돌려보낸다(서버가 준 permissions).
    if (!post.permissions.canEdit) {
      notify.error('수정할 수 없습니다.');
      await router.replace(`/posts/${post.id}`);
      return;
    }
    resetInputs({ categoryId: post.category.id, title: post.title, body: post.bodyMd });
    attachments.value = post.attachments;
    pending.value = [];
    state.value = 'ready';
  } catch (error) {
    if (isApiError(error) && (error.status === 404 || error.status === 403)) {
      state.value = 'not-found';
      return;
    }
    notify.error(isApiError(error) ? error.message : '글을 불러오지 못했습니다.');
    state.value = 'not-found';
  }
}

/** FR-POST-07: 서버에 보내기 전에 화면에서 막는다(문구는 서버 검증과 같다). */
function validate(): boolean {
  const next = emptyErrors();
  if (categoryId.value === null) next.categoryId.push('카테고리를 선택하세요.');

  const trimmedTitle = title.value.trim();
  if (trimmedTitle.length < 1 || trimmedTitle.length > MAX_TITLE_LENGTH) next.title.push(TITLE_LENGTH_MESSAGE);

  const trimmedBody = body.value.trim();
  if (trimmedBody.length < 1 || trimmedBody.length > MAX_BODY_LENGTH) next.bodyMd.push(BODY_LENGTH_MESSAGE);

  errors.value = next;
  return next.categoryId.length === 0 && next.title.length === 0 && next.bodyMd.length === 0;
}

/** 서버 400의 `details`를 해당 칸 아래에 보인다(NFR-SEC-06). */
function showServerDetails(error: { details?: { path: string; message: string }[] }): void {
  const next = emptyErrors();
  for (const detail of error.details ?? []) {
    if (detail.path === 'categoryId' || detail.path === 'title' || detail.path === 'bodyMd') next[detail.path].push(detail.message);
  }
  errors.value = next;
}

async function onSave(): Promise<void> {
  if (!validate()) return;
  if (categoryId.value === null) return;

  const payload = { categoryId: categoryId.value, title: title.value, bodyMd: body.value };
  const id = postId.value;
  if (isEdit.value && id === null) {
    state.value = 'not-found';
    return;
  }

  busy.value = true;
  errors.value = emptyErrors();
  try {
    // FR-POST-05: 수정은 카테고리·제목·본문을 한 번에 바꾼다(수정일은 서버가 갱신한다).
    const detail: PostDetail = isEdit.value ? await updatePost(id as number, payload) : await createPost(payload);
    // FR-POST-08: 저장에 성공하면 확인하지 않는다. 대기 목록도 여기서 비운다(이 뒤 화면 이동은 확인하지 않는다).
    resetInputs({ categoryId: detail.category.id, title: detail.title, body: detail.bodyMd });
    const waiting = pending.value.map((item) => item.file);
    pending.value = [];

    // FR-ATT-01: 작성 화면에서 고른 파일은 글을 저장할 때 함께 올린다. 수정 화면에서는 이미 올렸다.
    if (!isEdit.value && waiting.length > 0) {
      const failed = await uploadPendingFiles(detail.id, waiting);
      if (failed !== null) {
        // 글은 이미 저장됐으므로 수정 화면으로 돌려 거기서 다시 올리게 한다(04-screens §4).
        notify.error(`첨부 파일 ${failed.count}개를 올리지 못했습니다: ${failed.name} — ${failed.reason}`);
        await router.push(`/posts/${detail.id}/edit`);
        return;
      }
    }

    notify.success(isEdit.value ? '수정했습니다.' : '저장했습니다.');
    await router.push(`/posts/${detail.id}`);
  } catch (error) {
    if (isApiError(error)) {
      if (error.status === 404) {
        state.value = 'not-found';
        return;
      }
      showServerDetails(error);
      // 검증 오류가 아닌 것(403 등)은 칸 아래에 자리가 없으므로 알림으로 보인다.
      if ((error.details ?? []).length === 0) notify.error(error.message);
    } else {
      notify.error('저장하지 못했습니다.');
    }
  } finally {
    busy.value = false;
  }
}

/* -------------------------------------------------------------------------- */
/* 첨부 파일 동작(FR-ATT-01~04)                                                  */
/* -------------------------------------------------------------------------- */

/** 03-api §9 7번의 정책(한도·개수·확장자). 한 번만 읽는다. 실패해도 글 저장·수정은 막지 않는다. */
async function loadPolicy(): Promise<void> {
  if (policy.value !== null) return;
  try {
    policy.value = await getPolicy();
  } catch (error) {
    notify.error(isApiError(error) ? `첨부 파일 정보를 불러오지 못했습니다: ${error.message}` : '첨부 파일 정보를 불러오지 못했습니다.');
  }
}

/** [파일 선택]이 숨긴 `<input type="file">`을 연다(04-screens §4). */
function openFilePicker(): void {
  fileInput.value?.click();
}

/** 파일을 골랐다. input 값을 비워 같은 파일을 다시 고를 수 있게 한다(04-screens §4). */
function onPickFiles(event: Event): void {
  const input = event.target as HTMLInputElement;
  const chosen = Array.from(input.files ?? []);
  input.value = '';
  void addFiles(chosen);
}

/**
 * 고른 파일을 하나씩 검사해 더한다(FR-ATT-03·FR-ATT-04). 거부하면 `<파일이름>: <이유>`를 보이고 목록에 넣지 않는다.
 * 개수는 서버에 있는 첨부 + 대기 파일을 합쳐 센다. 수정 화면에서는 바로 올리고, 작성 화면에서는 대기 목록에 둔다(FR-ATT-01).
 */
async function addFiles(chosen: File[]): Promise<void> {
  const current = policy.value;
  if (current === null) {
    notify.error('첨부 파일 정보를 불러오지 못해 추가하지 못했습니다.');
    return;
  }
  for (const file of chosen) {
    const reason = checkFile(file, current) ?? checkCount(attachments.value.length + pending.value.length + 1, current.maxCount);
    if (reason !== null) {
      notify.error(`${file.name}: ${reason}`);
      continue;
    }
    if (isEdit.value) {
      await uploadNow(file);
    } else {
      pendingKey += 1;
      pending.value = [...pending.value, { key: pendingKey, file }];
    }
  }
}

/** FR-ATT-01(수정): 고른 파일은 바로 올리고 목록에 더한다. 글의 수정일은 바뀌지 않는다. */
async function uploadNow(file: File): Promise<void> {
  const id = postId.value;
  if (id === null) return;
  uploading.value = true;
  try {
    const created = await uploadAttachment(id, file);
    attachments.value = [...attachments.value, created];
    notify.success('첨부했습니다.');
  } catch (error) {
    notify.error(`${file.name}: ${apiReason(error)}`);
  } finally {
    uploading.value = false;
  }
}

/** FR-ATT-02: 확인을 받은 뒤 삭제하고 목록에서 뺀다(서버는 글의 수정일을 갱신하지 않는다). */
async function onRemoveAttachmentRow(row: AttachmentRow): Promise<void> {
  const id = postId.value;
  const attachment = row.attachment;
  if (id === null || attachment === null) return;
  if (!window.confirm(`첨부 파일 "${attachment.filename}"을(를) 삭제할까요?`)) return;
  try {
    await deleteAttachment(id, attachment.id);
    attachments.value = attachments.value.filter((item) => item.id !== attachment.id);
    notify.success('삭제했습니다.');
  } catch (error) {
    // 다른 곳에서 이미 지워진 것(404)이면 목록에서 빼고 이유를 보인다.
    if (isApiError(error) && error.status === 404) {
      attachments.value = attachments.value.filter((item) => item.id !== attachment.id);
    }
    notify.error(apiReason(error));
  }
}

/** FR-ATT-01(작성): 아직 올리지 않은 대기 파일을 목록에서 뺀다. */
function onRemovePendingRow(row: AttachmentRow): void {
  pending.value = pending.value.filter((item) => item.file !== row.file);
}

/**
 * FR-ATT-01(작성): 저장된 글에 대기 파일을 차례로 올린다.
 * 모두 성공하면 `null`, 아니면 올리지 못한 개수와 첫 실패의 파일 이름·이유를 돌려준다.
 */
async function uploadPendingFiles(
  targetId: number,
  files: File[],
): Promise<{ count: number; name: string; reason: string } | null> {
  const failures: { name: string; reason: string }[] = [];
  for (const file of files) {
    try {
      await uploadAttachment(targetId, file);
    } catch (error) {
      failures.push({ name: file.name, reason: apiReason(error) });
    }
  }
  if (failures.length === 0) return null;
  const first = failures[0];
  return { count: failures.length, name: first.name, reason: first.reason };
}

/** 서버 오류의 이유 문자열. `details`가 있으면 그 문구를 우선한다(FR-ATT-03·04는 항목별 이유를 준다). */
function apiReason(error: unknown): string {
  if (!isApiError(error)) return '서버에 보내지 못했습니다.';
  const detail = error.details?.[0]?.message;
  return detail === undefined || detail === '' ? error.message : detail;
}

/** [취소]도 떠나므로 FR-POST-08의 확인을 거친다(아래 가드가 같이 처리한다). */
async function onCancel(): Promise<void> {
  const id = postId.value;
  await router.push(isEdit.value && id !== null ? `/posts/${id}` : '/');
}

/* -------------------------------------------------------------------------- */
/* FR-POST-08: 저장하지 않고 떠나는 것을 두 방향으로 막는다.                   */
/* -------------------------------------------------------------------------- */

onBeforeRouteLeave(() => {
  if (!dirty.value) return true;
  // 화면 안의 이동(다른 주소·뒤로 가기·[취소])은 브라우저가 아니라 라우터가 정하므로 여기서 확인한다.
  return window.confirm(LEAVE_MESSAGE);
});

function onBeforeUnload(event: BeforeUnloadEvent): void {
  // 탭을 닫거나 새로 고치는 것은 라우터를 거치지 않는다. 브라우저 확인 대화상자를 띄운다.
  event.preventDefault();
  event.returnValue = '';
}

function stopBlockingUnload(): void {
  window.removeEventListener('beforeunload', onBeforeUnload);
}

watch(
  dirty,
  (value) => {
    if (value) window.addEventListener('beforeunload', onBeforeUnload);
    else stopBlockingUnload();
  },
  { immediate: true },
);

// 화면이 떠난 뒤에는(`route`는 전역이라 주소 감시가 계속 돈다) 다시 채우지 않는다.
let mounted = true;
onBeforeUnmount(() => {
  mounted = false;
  stopBlockingUnload();
});

// 작성 ↔ 수정을 같은 화면을 쓴다(04-screens §2). 주소가 바뀌면 새로 채운다.
watch(
  () => [route.name, route.params.id, route.query.categoryId],
  () => {
    if (mounted) void load();
  },
  { immediate: true },
);
</script>

<template>
  <v-container v-if="state === 'loading'">
    <div class="d-flex justify-center py-10">
      <v-progress-circular indeterminate :size="28" :width="2" />
    </div>
  </v-container>

  <v-container v-else-if="state === 'not-found'">
    <p class="text-body-1 mb-4">글을 찾을 수 없습니다.</p>
    <v-btn variant="text" to="/">목록으로</v-btn>
  </v-container>

  <v-container v-else :key="formKey">
    <h1 class="text-h6 mb-4">{{ heading }}</h1>

    <form novalidate @submit.prevent="onSave">
      <v-select
        v-model="categoryId"
        label="카테고리"
        name="categoryId"
        :items="categoryItems"
        item-title="title"
        item-value="value"
        :error-messages="errorOf('categoryId')"
        class="mb-2"
      />
      <v-text-field
        v-model="title"
        label="제목"
        name="title"
        :counter="MAX_TITLE_LENGTH"
        :error-messages="errorOf('title')"
        class="mb-2"
      />

      <!-- FR-POST-04: WYSIWYG로 열고, 화면이 주고받는 값은 Markdown 원문이다. -->
      <MarkdownEditor v-model="body" />
      <!-- FR-POST-07: 본문 검증 문구는 편집기 아래에 보인다. -->
      <p v-for="message in errorOf('bodyMd')" :key="message" class="text-body-2 text-error mt-1">{{ message }}</p>

      <!-- 첨부 파일 칸(편집기 아래, FR-ATT-01~04, 04-screens §4). 파일 이름은 `{{ }}`로만 출력한다(NFR-SEC-04). -->
      <section class="mt-4" aria-label="첨부 파일">
        <h2 class="text-subtitle-1 mb-1">첨부 파일</h2>
        <p v-if="policy !== null" class="text-body-2 text-medium-emphasis mb-2">
          파일당 최대 {{ formatSize(policy.maxBytes) }}, 글당 {{ policy.maxCount }}개. 허용: {{ policy.extensions.join(', ') }}
        </p>

        <ul v-if="attachmentRows.length > 0" class="attachment-list mb-2">
          <li v-for="row in attachmentRows" :key="row.key" class="attachment-row">
            <span class="attachment-name">{{ row.name }}</span>
            <span class="d-flex align-center flex-wrap ga-2">
              <span class="text-body-2 text-medium-emphasis">{{ formatSize(row.size) }}</span>
              <v-btn
                v-if="row.pending"
                size="small"
                variant="text"
                :aria-label="`${row.name} 빼기`"
                :disabled="busy || uploading"
                @click="onRemovePendingRow(row)"
                >빼기</v-btn
              >
              <v-btn
                v-else
                size="small"
                variant="text"
                color="error"
                :aria-label="`${row.name} 삭제`"
                :disabled="busy || uploading"
                @click="onRemoveAttachmentRow(row)"
                >삭제</v-btn
              >
            </span>
          </li>
        </ul>

        <div class="d-flex align-center flex-wrap ga-2">
          <v-btn variant="tonal" :disabled="policy === null || busy || uploading" @click="openFilePicker">파일 선택</v-btn>
          <!-- 숨긴 선택 칸: [파일 선택]이 연다. `accept`는 정책 목록에서 만든다(FR-ATT-04). -->
          <input
            ref="fileInput"
            class="attachment-input"
            type="file"
            multiple
            name="attachments"
            aria-label="파일 첨부"
            :accept="fileAccept"
            @change="onPickFiles"
          />
          <span v-if="uploading" class="text-body-2 text-medium-emphasis">올리는 중…</span>
        </div>
      </section>

      <div class="d-flex flex-wrap ga-2 mt-4">
        <v-btn type="submit" color="primary" :loading="busy">저장</v-btn>
        <v-btn variant="text" :disabled="busy" @click="onCancel">취소</v-btn>
      </div>
    </form>
  </v-container>
</template>

<style scoped>
/* FR-ATT-05·NFR-UX-02: 긴 파일 이름은 줄을 바꿔 360px에서도 가로로 넘치지 않는다(04-screens §4). */
.attachment-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.attachment-row {
  margin-bottom: 8px;
}
.attachment-name {
  word-break: break-all;
}
/* [파일 선택]이 여는 칸이므로 화면에 보이지 않게 둔다. */
.attachment-input {
  display: none;
}
</style>

