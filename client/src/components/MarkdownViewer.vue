<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import DOMPurify from 'dompurify';
import Editor from '@toast-ui/editor';
import '@toast-ui/editor/dist/toastui-editor.css';

/**
 * Markdown 뷰어(04-screens §5, FR-POST-02). 화면에 HTML 문자열을 넣지 않는다 — 본문은 편집기가 렌더링한다.
 * 서버가 내보내는 본문은 원문 Markdown이므로, 들어 있는 HTML은 뷰어의 차단기로 걸러낸다(NFR-SEC-04).
 */
const props = defineProps<{ source: string }>();

const root = ref<HTMLElement | null>(null);
/** `viewer: true`로 만들면 뷰어 쪽 구현이 나온다(기본 export에 타입이 있다). */
let viewer: ReturnType<typeof Editor.factory> | null = null;

onMounted(() => {
  if (root.value === null) return;
  viewer = Editor.factory({
    el: root.value,
    viewer: true,
    initialValue: props.source,
    usageStatistics: false, // NFR-SEC-07: 외부로 이용 데이터를 보내지 않는다.
    customHTMLSanitizer: (html: string) => DOMPurify.sanitize(html),
  });
});

// 같은 화면에서 다른 글로 넘어갈 때(주소만 바뀔 때) 뷰어를 다시 만들지 않고 본문만 갈아치운다.
watch(
  () => props.source,
  (source) => {
    if (viewer !== null) viewer.setMarkdown(source);
  },
);

onBeforeUnmount(() => {
  viewer?.destroy();
  viewer = null;
});
</script>

<template>
  <div ref="root" class="markdown-viewer"></div>
</template>

<style scoped>
/* 뷰어가 제 높이를 재므로 옆으로 넘는 표·코드는 여기서만 스크롤하게 한다(NFR-UX-02). */
.markdown-viewer {
  overflow-x: auto;
}
</style>
