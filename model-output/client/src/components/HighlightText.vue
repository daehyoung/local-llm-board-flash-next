<script setup lang="ts">
import { computed } from 'vue';
import { splitHighlight } from '@/utils/highlight';

/**
 * 검색어 강조(04-screens §5, FR-SRCH-06). 조각을 `<mark>`와 텍스트 노드로만 렌더링한다.
 * 화면에 HTML 문자열을 넣지 않는다(NFR-SEC-04).
 */
const props = defineProps<{ text: string; terms?: string[] }>();

const pieces = computed(() => splitHighlight(props.text ?? '', props.terms ?? []));
</script>

<template>
  <!-- 조각 사이에 공백이 들어가면 안 되므로 한 줄로 쓴다(들여쓰기는 속성 안에서만 한다). -->
  <span class="highlight-text"><template v-for="(piece, index) in pieces" :key="index"><mark v-if="piece.hit">{{ piece.text }}</mark><template v-else>{{ piece.text }}</template></template></span>
</template>

<style scoped>
/* 기본 `<mark>`는 노란 바탕에 글자색이 바뀐다. 두 줄 발췌(회색) 안에서 색이 튀지 않게 얕게만 칠한다. */
.highlight-text :deep(mark) {
  background: rgb(255 214 120 / 0.55);
  color: inherit;
  padding: 0 1px;
  border-radius: 2px;
}
</style>
