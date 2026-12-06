<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { recategorizePost } from '@/api/admin';
import { attachmentUrl } from '@/api/attachments';
import { isApiError } from '@/api/client';
import { deletePost, getPost } from '@/api/posts';
import type { PostDetail } from '@/api/types';
import { useNotify } from '@/composables/notify';
import { useCategoriesStore } from '@/stores/categories';
import { formatKst } from '@/utils/date';
import { formatSize } from '@/utils/files';
import MarkdownViewer from '@/components/MarkdownViewer.vue';

/**
 * 글 상세 화면(04-screens §4 PostDetailView, FR-POST-02).
 * 볼 수 있는 동작만 버튼으로 보여 준다(FR-PERM-06) — 판정은 서버가 준 `permissions`를 그대로 따른다.
 */
const route = useRoute();
const router = useRouter();
const notify = useNotify();
const categories = useCategoriesStore();

type State = 'loading' | 'ready' | 'not-found' | 'error';

const state = ref<State>('loading');
const post = ref<PostDetail | null>(null);
const errorMessage = ref('');

const deleteDialog = ref(false);
const categoryDialog = ref(false);
const busy = ref(false);
/** [분류 변경] 대화상자의 선택 값. */
const targetCategoryId = ref<number | null>(null);

/** `/posts/:id`의 id. 숫자가 아닌 값(손으로 고친 주소)은 서버에 보내지 않고 곧바로 "없는 글"로 답한다. */
const postId = computed<number | null>(() => {
  const raw = Array.isArray(route.params.id) ? route.params.id[0] : route.params.id;
  if (raw === undefined || !/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
});

const updatedAtShown = computed(() => post.value !== null && post.value.updatedAt !== post.value.createdAt);

/** FR-ATT-05: 첨부 목록은 상세 응답이 주는 순서(id 순)대로 보인다. 목록·검색 응답에는 없다(03-api §9 6번). */
const attachments = computed(() => post.value?.attachments ?? []);

/** 하위는 "상위 › 하위"로 표시(04-screens §4). */
const categoryItems = computed(() => categories.ordered.map((category) => ({ title: category.label, value: category.id })));

async function load(): Promise<void> {
  const id = postId.value;
  if (id === null) {
    state.value = 'not-found';
    post.value = null;
    return;
  }
  state.value = 'loading';
  errorMessage.value = '';
  try {
    post.value = await getPost(id);
    state.value = 'ready';
  } catch (error) {
    post.value = null;
    if (isApiError(error) && error.status === 404) {
      // FR-POST-06: 삭제된 글의 상세는 여기서 404가 된다.
      state.value = 'not-found';
      return;
    }
    errorMessage.value = isApiError(error) ? error.message : '글을 불러오지 못했습니다.';
    state.value = 'error';
  }
}

async function goEdit(): Promise<void> {
  if (post.value === null) return;
  await router.push(`/posts/${post.value.id}/edit`);
}

async function openCategoryDialog(): Promise<void> {
  if (post.value === null) return;
  targetCategoryId.value = post.value.category.id;
  categoryDialog.value = true;
  try {
    await categories.load();
  } catch {
    notify.error('카테고리를 불러오지 못했습니다.');
  }
}

/** FR-POST-06: 확인을 받은 뒤에 삭제한다. 삭제 뒤 목록으로 간다(목록·검색·상세에서 사라진다). */
async function onDelete(): Promise<void> {
  if (post.value === null) return;
  busy.value = true;
  try {
    await deletePost(post.value.id);
    deleteDialog.value = false;
    notify.success('삭제했습니다.');
    await router.push('/');
  } catch (error) {
    deleteDialog.value = false;
    notify.error(isApiError(error) ? error.message : '삭제하지 못했습니다.');
  } finally {
    busy.value = false;
  }
}

/** FR-PERM-04: 관리자의 분류 변경. 제목·본문·작성자·수정일은 바뀌지 않는다(서버가 준 값으로 화면을 갱신한다). */
async function onRecategorize(): Promise<void> {
  if (post.value === null || targetCategoryId.value === null) return;
  if (targetCategoryId.value === post.value.category.id) {
    categoryDialog.value = false;
    return;
  }
  busy.value = true;
  try {
    post.value = await recategorizePost(post.value.id, targetCategoryId.value);
    categoryDialog.value = false;
    notify.success('분류를 변경했습니다.');
  } catch (error) {
    notify.error(isApiError(error) ? error.message : '분류를 변경하지 못했습니다.');
  } finally {
    busy.value = false;
  }
}

watch(() => route.params.id, () => void load(), { immediate: true });
</script>

<template>
  <v-container v-if="state === 'loading'">
    <div class="d-flex justify-center py-10">
      <v-progress-circular indeterminate :size="28" :width="2" />
    </div>
  </v-container>

  <!-- FR-POST-06: 삭제된 글과 없는 주소는 같은 답을 준다 -->
  <v-container v-else-if="state === 'not-found'">
    <p class="text-body-1 mb-4">글을 찾을 수 없습니다.</p>
    <v-btn variant="text" to="/">목록으로</v-btn>
  </v-container>

  <v-container v-else-if="state === 'error'">
    <p class="text-body-1 mb-4">{{ errorMessage }}</p>
    <v-btn variant="text" class="mr-2" @click="load">다시 시도</v-btn>
    <v-btn variant="text" to="/">목록으로</v-btn>
  </v-container>

  <v-container v-else-if="post">
    <h1 class="text-h5 mb-2">{{ post.title }}</h1>

    <div class="d-flex align-center flex-wrap ga-2 text-body-2 text-medium-emphasis mb-2">
      <v-chip size="small" variant="tonal" label>{{ post.category.name }}</v-chip>
      <span>{{ post.author.displayName }}</span>
      <span>작성일 {{ formatKst(post.createdAt) }}</span>
      <!-- FR-POST-02: 수정일은 수정한 경우에만 보인다 -->
      <span v-if="updatedAtShown">수정일 {{ formatKst(post.updatedAt) }}</span>
    </div>

    <v-divider class="mb-4" />

    <div class="d-flex flex-wrap ga-2 mb-6">
      <!-- FR-PERM-06: 서버가 허용한 동작만 버튼으로 보여 준다 -->
      <v-btn v-if="post.permissions.canEdit" variant="tonal" color="primary" @click="goEdit">수정</v-btn>
      <v-btn v-if="post.permissions.canRecategorize" variant="tonal" @click="openCategoryDialog">분류 변경</v-btn>
      <v-btn v-if="post.permissions.canDelete" variant="tonal" color="error" @click="deleteDialog = true">삭제</v-btn>
    </div>

    <!-- FR-POST-02: 서식이 적용된 본문. 화면에 HTML 문자열을 넣지 않고 뷰어가 렌더링한다. -->
    <MarkdownViewer :source="post.bodyMd" />

    <!--
      FR-ATT-05·FR-ATT-06: 본문 아래 첨부 목록(첨부가 있을 때만). 링크 문구는 파일 이름 그대로이고, 링크를 누르면
      그 주소(03-api §9 5번)에서 내려받는다. 이미지 첨부도 <img>로 보이지 않는다 — 서버가 어떤 형식이든
      `attachment` + `application/octet-stream` + `nosniff`로 주기 때문이다. 파일 이름은 `{{ }}`로만 출력한다(NFR-SEC-04).
      상세에는 첨부 삭제 단추가 없다(수정 화면에서 한다 — 04-screens §4).
    -->
    <section v-if="attachments.length > 0" class="mt-8" aria-label="첨부 파일">
      <h2 class="text-subtitle-1 mb-2">첨부 파일 ({{ attachments.length }})</h2>
      <ul class="attachment-list">
        <li v-for="attachment in attachments" :key="attachment.id" class="attachment-row">
          <a
            class="attachment-name text-primary text-decoration-underline"
            :href="attachmentUrl(post.id, attachment.id)"
            :download="attachment.filename"
            >{{ attachment.filename }}</a
          >
          <span class="text-body-2 text-medium-emphasis">{{ formatSize(attachment.sizeBytes) }}</span>
        </li>
      </ul>
    </section>

    <!-- FR-POST-06: 삭제는 확인을 거친다 -->
    <v-dialog v-model="deleteDialog" max-width="420">
      <v-card title="글 삭제">
        <v-card-text>이 글을 삭제할까요?</v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="busy" @click="deleteDialog = false">취소</v-btn>
          <v-btn variant="tonal" color="error" :loading="busy" @click="onDelete">삭제</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="categoryDialog" max-width="420">
      <v-card title="분류 변경">
        <v-card-text>
          <v-select
            v-model="targetCategoryId"
            label="카테고리"
            :items="categoryItems"
            item-title="title"
            item-value="value"
            density="compact"
          />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="busy" @click="categoryDialog = false">취소</v-btn>
          <v-btn variant="tonal" color="primary" :loading="busy" @click="onRecategorize">옮기기</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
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
  display: block;
  word-break: break-all;
  max-width: 100%;
}
</style>
