<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { LocationQuery, LocationQueryValue } from 'vue-router';

import { isApiError } from '@/api/client';
import { DEFAULT_POST_FILTERS, MAX_Q_LENGTH, listPosts } from '@/api/posts';
import type { PostFilters, PostListQuery, PostSearchDraft, SearchField, SearchSort } from '@/api/posts';
import type { Page, PostSummary } from '@/api/types';
import HighlightText from '@/components/HighlightText.vue';
import PostSearchBar from '@/components/PostSearchBar.vue';
import { formatKst } from '@/utils/date';
import { searchTerms } from '@/utils/highlight';

/**
 * 목록·검색 화면(04-screens §4 PostListView). 검색 조건은 모두 URL 쿼리와 맞춘다(FR-SRCH-07):
 * 주소를 공유하거나 뒤로 가면 같은 결과가 다시 나온다.
 */
const route = useRoute();
const router = useRouter();

const result = ref<Page<PostSummary> | null>(null);
const loading = ref(false);
const errorMessage = ref('');
/** 조건을 빠르게 바꾸면 이전 요청이 나중에 답할 수 있다. 마지막 요청만 화면에 반영한다. */
let lastRequest = 0;

/** 화면 상태는 URL에서 읽는다(URL이 유일한 기준). */
const filters = computed<PostFilters>(() => filtersFromQuery(route.query));
const terms = computed(() => searchTerms(filters.value.q));
const pageCount = computed(() => {
  const page = result.value;
  if (page === null || page.size < 1) return 1;
  return Math.max(1, Math.ceil(page.total / page.size));
});

async function load(): Promise<void> {
  const request = ++lastRequest;
  loading.value = true;
  errorMessage.value = '';
  try {
    const page = await listPosts(queryOf(filters.value));
    if (request !== lastRequest) return;
    result.value = page;
  } catch (error) {
    if (request !== lastRequest) return;
    result.value = null;
    // 서버 검증 메시지(400)도 그대로 보인다(NFR-SEC-06).
    errorMessage.value = isApiError(error) ? error.message : '검색 결과를 불러오지 못했습니다.';
  } finally {
    if (request === lastRequest) loading.value = false;
  }
}

async function push(next: PostFilters): Promise<void> {
  const query = queryFromFilters(next);
  // 이미 같은 조건이면 주소를 다시 밀지 않는다(뒤로 가기에 같은 주소가 쌓이는 것을 막는다).
  if (sameQuery(query, queryFromFilters(filters.value))) return;
  await router.push({ path: '/', query });
}

function onSearch(draft: PostSearchDraft): void {
  // 조건을 바꾸면 첫 페이지로 되돌린다(URL의 `page`를 지운다 — 04-screens §5 CategoryTree와 같다).
  void push({ ...filters.value, ...draft, page: 1 });
}

function onReset(): void {
  void push({ ...DEFAULT_POST_FILTERS });
}

function onPage(page: number): void {
  void push({ ...filters.value, page });
}

function openPost(post: PostSummary): void {
  void router.push(`/posts/${post.id}`);
}

// FR-SRCH-07: URL이 바뀌면(검색·페이지·카테고리·뒤로 가기) 다시 조회한다.
watch(() => route.query, () => void load(), { immediate: true });

/** 서버로 보내는 값(03-api §6). 기본값도 명시적으로 보낸다 — 서버가 응답 `page`·`size`로 돌려주는 값과 같아진다. */
function queryOf(f: PostFilters): PostListQuery {
  return {
    q: f.q.trim() === '' ? undefined : f.q,
    field: f.field,
    categoryId: f.categoryId ?? undefined,
    from: f.from === '' ? undefined : f.from,
    to: f.to === '' ? undefined : f.to,
    sort: f.sort,
    page: f.page,
  };
}

/** URL에 남길 값. 기본값은 남기지 않는다(주소를 짧게 공유한다). */
function queryFromFilters(f: PostFilters): Record<string, string> {
  const query: Record<string, string> = {};
  if (f.q.trim() !== '') query.q = f.q;
  if (f.field !== 'all') query.field = f.field;
  if (f.categoryId !== null) query.categoryId = String(f.categoryId);
  if (f.from !== '') query.from = f.from;
  if (f.to !== '') query.to = f.to;
  if (f.sort !== 'latest') query.sort = f.sort;
  if (f.page > 1) query.page = String(f.page);
  return query;
}

function sameQuery(a: Record<string, string>, b: Record<string, string>): boolean {
  const key = (query: Record<string, string>): string =>
    Object.entries(query)
      .map(([name, value]) => `${name}=${value}`)
      .sort()
      .join('&');
  return key(a) === key(b);
}

/**
 * URL → 화면 상태. 손으로 고친 주소가 서버 400을 만들지 않도록, 범위를 벗어나는 값은 기본값으로 고른다
 * (서버가 거부할 값을 그대로 보내지 않는다). 길이가 넘는 검색어는 자른다.
 */
function filtersFromQuery(query: LocationQuery): PostFilters {
  const filters: PostFilters = { ...DEFAULT_POST_FILTERS };

  const q = single(query.q);
  if (q !== undefined) filters.q = q.slice(0, MAX_Q_LENGTH);

  const field = single(query.field);
  if (field === 'all' || field === 'title' || field === 'author') filters.field = field as SearchField;

  filters.categoryId = positiveInt(single(query.categoryId));

  const from = kstDate(single(query.from));
  if (from !== null) filters.from = from;
  const to = kstDate(single(query.to));
  if (to !== null) filters.to = to;

  const sort = single(query.sort);
  if (sort === 'latest' || sort === 'relevance') filters.sort = sort as SearchSort;

  const page = positiveInt(single(query.page));
  if (page !== null) filters.page = page;

  return filters;
}

function single(value: LocationQueryValue | LocationQueryValue[] | undefined): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

/** 1 이상의 정수 문자열만 Accept. 그 밖은 null(값 없음). */
function positiveInt(value: string | undefined): number | null {
  if (value === undefined || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

/** `YYYY-MM-DD` 형식이면서 실재하는 날짜만(서버 `parseKstDate`와 같은 기준, FR-SRCH-04). */
function kstDate(value: string | undefined): string | null {
  const matched = value === undefined ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (matched === null) return null;
  const [year, month, day] = [Number(matched[1]), Number(matched[2]), Number(matched[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  const real =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? (value as string) : null;
}
</script>

<template>
  <v-container>
    <h1 class="text-h6 mb-3">글 목록</h1>

    <PostSearchBar :filters="filters" @search="onSearch" @reset="onReset" />

    <v-alert v-if="errorMessage" color="error" variant="tonal" density="compact" class="mb-4" :text="errorMessage" />

    <div v-else-if="loading" class="d-flex justify-center py-10">
      <v-progress-circular indeterminate :size="28" :width="2" />
    </div>

    <!-- FR-SRCH-02: 조건은 맞지만 글이 없는 경우 -->
    <p v-else-if="result === null || result.items.length === 0" class="text-body-2 text-medium-emphasis py-10">
      검색 결과가 없습니다.
    </p>

    <template v-else>
      <v-list variant="outlined" rounded class="border-thin">
        <v-list-item
          v-for="post in result.items"
          :key="post.id"
          class="border-b-sm cursor-pointer py-3"
          @click="openPost(post)"
        >
          <v-list-item-title class="mb-1 text-body-1">
            <HighlightText :text="post.title" :terms="terms" />
          </v-list-item-title>

          <div class="d-flex align-center flex-wrap ga-2 text-body-2 text-medium-emphasis">
            <v-chip size="x-small" variant="tonal" label>{{ post.category.name }}</v-chip>
            <span>{{ post.author.displayName }}</span>
            <span>{{ formatKst(post.createdAt) }}</span>
          </div>

          <!-- FR-SRCH-06: 발췌는 회색 두 줄, 검색어는 강조 -->
          <div class="post-excerpt text-body-2 text-medium-emphasis mt-1">
            <HighlightText :text="post.excerpt" :terms="terms" />
          </div>
        </v-list-item>
      </v-list>

      <div v-if="pageCount > 1" class="d-flex justify-center mt-4">
        <v-pagination
          :model-value="filters.page"
          :length="pageCount"
          :total-visible="7"
          density="comfortable"
          @update:model-value="onPage"
        />
      </div>
    </template>
  </v-container>
</template>

<style scoped>
.post-excerpt {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>
