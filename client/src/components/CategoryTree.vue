<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useNotify } from '@/composables/notify';
import { useCategoriesStore } from '@/stores/categories';

/**
 * 카테고리 트리(04-screens §5). 서랍(04-screens §3)에 걸리는 컴포넌트라 마운트될 때 한 번 읽는다.
 * 고르면 현재 검색 조건을 유지한 채 `categoryId`만 바꾸고 페이지를 1로 되린다(FR-SRCH-04, FR-SRCH-07).
 */
const route = useRoute();
const router = useRouter();
const notify = useNotify();
const categories = useCategoriesStore();

// 실패해도 목록 자체는 볼 수 있다(서버가 카테고리를 못 읽는 것과 목록을 못 읽는 것은 다른 요청이다).
void categories.load().catch(() => {
  notify.error('카테고리를 불러오지 못했습니다.');
});

/** 선택으로 표시할 카테고리. 목록 화면이 아니면(상세·작성 화면) 어떤 것도 선택되지 않은 것과 같다. */
const selectedId = computed<number | null>(() => {
  if (route.name !== 'post-list') return null;
  const value = single(route.query.categoryId);
  const id = value === undefined ? Number.NaN : Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
});

/** 항목을 골랐을 때의 주소. 목록 화면에서는 남은 조건을 그대로 두고, 다른 화면에서는 목록으로 간다. */
function pick(categoryId: number | null): void {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(route.query)) {
    // `categoryId`와 `page`는 여기서 정한다. 그 밖의 검색 조건(`q`, `field`, …)은 그대로 둔다(FR-SRCH-07).
    if (key === 'categoryId' || key === 'page') continue;
    const one = single(value);
    if (one !== undefined && one !== '') query[key] = one;
  }
  if (categoryId !== null) query.categoryId = String(categoryId);
  // 페이지는 1로 되린다. 기본값(1)은 URL에 남기지 않는다(PostListView의 주소와 같은 규칙).

  void router.push({ path: '/', query });
}

/** vue-router는 같은 키가 두 번 오면 값을 배열로 준다. 이 화면이 만드는 주소는 모두 단일 값이므로 앞의 것만 쓴다. */
function single(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}
</script>

<template>
  <div class="pt-2">
    <div class="text-subtitle-2 px-4 pb-1">카테고리</div>
    <v-list density="compact" nav>
      <v-list-item title="전체" link :active="selectedId === null" @click="pick(null)" />

      <template v-for="top in categories.tree" :key="top.id">
        <v-list-group v-if="top.children.length > 0">
          <template v-slot:activator="{ props }">
            <!-- `props`에 그룹을 여닫는 동작이 들어 있다. `@click`은 그 뒤에 붙어 두 동작이 같이 실행된다. -->
            <v-list-item
              v-bind="props"
              :title="top.name"
              :active="selectedId === top.id"
              link
              @click="pick(top.id)"
            />
          </template>
          <v-list-item
            v-for="child in top.children"
            :key="child.id"
            :title="child.name"
            density="compact"
            link
            :active="selectedId === child.id"
            @click="pick(child.id)"
          />
        </v-list-group>

        <v-list-item
          v-else
          :title="top.name"
          link
          :active="selectedId === top.id"
          @click="pick(top.id)"
        />
      </template>
    </v-list>
  </div>
</template>
