<script setup lang="ts">
import { ref, watch } from 'vue';
import type { PostFilters, PostSearchDraft, SearchField, SearchSort } from '@/api/posts';
import { DEFAULT_POST_FILTERS, MAX_Q_LENGTH } from '@/api/posts';

/**
 * 검색 조건 입력 칸(04-screens §4 PostListView의 위쪽).
 * 입력 값은 이 화면이 가지고, [검색]·Enter를 눌러야만 목록이 움직인다(한 글자 쓸 때마다 요청을 보내지 않는다).
 * `categoryId`는 서랍의 트리(CategoryTree), `page`는 아래쪽 `v-pagination`이 정한다.
 */
const props = defineProps<{ filters: PostFilters }>();
const emit = defineEmits<{ search: [PostSearchDraft]; reset: [] }>();

const FIELD_ITEMS = [
  { value: 'all', title: '전체' },
  { value: 'title', title: '제목' },
  { value: 'author', title: '작성자' },
] as const;
const SORT_ITEMS = [
  { value: 'latest', title: '최신순' },
  { value: 'relevance', title: '관련도순' },
] as const;

/** v-select의 값은 문자열로 받고 보낼 때 타입을 고른다(화면 상태 타입을 상자에 묶지 않는다). */
const q = ref('');
const field = ref<string>(DEFAULT_POST_FILTERS.field);
const sort = ref<string>(DEFAULT_POST_FILTERS.sort);
const from = ref('');
const to = ref('');

/** URL이 먼저 바뀌면(트리 선택·뒤로 가기·초기화) 입력 칸도 따라 고른다. */
watch(
  () => props.filters,
  (filters) => {
    q.value = filters.q;
    field.value = filters.field;
    sort.value = filters.sort;
    from.value = filters.from;
    to.value = filters.to;
  },
  { immediate: true },
);

function submit(): void {
  emit('search', {
    q: q.value,
    field: fieldOf(field.value),
    sort: sortOf(sort.value),
    from: from.value,
    to: to.value,
  });
}

function reset(): void {
  q.value = '';
  field.value = DEFAULT_POST_FILTERS.field;
  sort.value = DEFAULT_POST_FILTERS.sort;
  from.value = '';
  to.value = '';
  emit('reset');
}

function fieldOf(value: string): SearchField {
  return value === 'title' || value === 'author' ? value : 'all';
}

function sortOf(value: string): SearchSort {
  return value === 'relevance' ? 'relevance' : 'latest';
}
</script>

<template>
  <v-card variant="outlined" class="mb-4">
    <v-card-text>
      <v-row dense align="center" class="gy-3">
        <v-col cols="12" md="6" lg="4">
          <v-text-field
            v-model="q"
            label="검색어"
            name="q"
            density="compact"
            hide-details="auto"
            :maxlength="MAX_Q_LENGTH"
            @keyup.enter="submit"
          />
        </v-col>

        <v-col cols="6" sm="4" md="3" lg="2">
          <v-select
            v-model="field"
            label="대상"
            name="field"
            :items="FIELD_ITEMS"
            item-title="title"
            item-value="value"
            density="compact"
            hide-details
          />
        </v-col>

        <v-col cols="6" sm="4" md="3" lg="2">
          <v-select
            v-model="sort"
            label="정렬"
            name="sort"
            :items="SORT_ITEMS"
            item-title="title"
            item-value="value"
            density="compact"
            hide-details
          />
        </v-col>

        <v-col cols="6" sm="4" md="3" lg="2">
          <v-text-field v-model="from" label="시작일" name="from" type="date" density="compact" hide-details />
        </v-col>

        <v-col cols="6" sm="4" md="3" lg="2">
          <v-text-field v-model="to" label="종료일" name="to" type="date" density="compact" hide-details />
        </v-col>

        <v-col cols="12" sm="4" md="3" lg="2">
          <v-btn color="primary" variant="tonal" @click="submit">검색</v-btn>
          <v-btn variant="text" class="ml-2" @click="reset">초기화</v-btn>
        </v-col>
      </v-row>
    </v-card-text>
  </v-card>
</template>
