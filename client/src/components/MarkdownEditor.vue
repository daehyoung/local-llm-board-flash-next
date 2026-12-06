<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import DOMPurify from 'dompurify';
import Editor from '@toast-ui/editor';
import '@toast-ui/editor/dist/toastui-editor.css';
// 한국어 도구모음·메시지(단, 이 파일은 `language: 'ko-KR'`을 쓸 때 필요하다).
import '@toast-ui/editor/dist/i18n/ko-kr';

import { useNotify } from '@/composables/notify';

/**
 * Markdown 편집기(04-screens §5, FR-POST-04·FR-POST-09).
 * WYSIWYG로 열고 도구모음에서 Markdown 모드로 바꿀 수 있고, 화면이 다루는 값은 항상 **Markdown 원문**이다.
 * 이미지는 업로드하지 않는다 — 붙여 넣기·끌어 놓기 모두 `addImageBlobHook`를 거치므로,
 * 거기서 알림만 보이고 콜백을 부르지 않으면 본문에 들어가지 않는다(FR-POST-09).
 * 별도 CSS는 넣지 않는다 — 360px에서도 편집기가 자기 칸 안에서 그리고([더 보기]로 남는 단추를 접는다) 화면이 넘치지 않는다(NFR-UX-02).
 */

/** FR-ATT-06: 이미지가 아닌 파일을 편집기에 끌어 놓았을 때의 문구(04-screens §5). */
const FILE_BLOCKED_MESSAGE = '파일은 아래 첨부 파일 칸에서 올려 주세요.';
/** FR-POST-09: 이미지를 넣으려 할 때의 문구. 첨부를 막으면서도 이 문구는 그대로 쓴다. */
const IMAGE_BLOCKED_MESSAGE = '이미지 업로드는 지원하지 않습니다';

// FR-ATT-06·FR-POST-09(2026-10-26 요구사항 1.1): 파일은 편집기 **바깥에서** 막는다.
// `root`에 capture 단계 리스너를 두면 편집 영역 안쪽의 처리보다 먼저 잡으므로, 파일이 든
// `drop`·`paste`는 본문에 들어가지 않고 알림만 뜬다. 이미지가 아닌 파일은 첨부 칸을 가리킨다.
// 라이브러리는 이미지 파일만 `addImageBlobHook`로 보내므로 그 훅은 두 번째 방어로 둔다(04-screens §5).

const props = defineProps<{ modelValue: string; height?: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const notify = useNotify();
const root = ref<HTMLElement | null>(null);
let editor: InstanceType<typeof Editor> | null = null;
/** capture 리스너를 붙인 요소. 뗄 때도 같은 요소를 써야 한다. */
let guarded: HTMLElement | null = null;

onMounted(() => {
  const el = root.value;
  if (el === null) return;
  editor = new Editor({
    el,
    height: props.height ?? '480px',
    initialEditType: 'wysiwyg',
    previewStyle: 'tab',
    hideModeSwitch: false, // FR-POST-04: Markdown 모드로 바꿀 수 있어야 한다.
    initialValue: props.modelValue,
    language: 'ko-KR',
    usageStatistics: false, // NFR-SEC-07: 외부로 이용 데이터를 보내지 않는다.
    customHTMLSanitizer: (html: string) => DOMPurify.sanitize(html), // NFR-SEC-04
    hooks: {
      addImageBlobHook: () => {
        // FR-POST-09의 문구를 그대로 쓴다. 콜백을 부르지 않으므로 본문에 들어가지 않는다.
        notify.error('이미지 업로드는 지원하지 않습니다');
      },
    },
  });
  editor.on('change', () => {
    if (editor !== null) emit('update:modelValue', editor.getMarkdown());
  });

  // FR-ATT-06: capture(`true`)로 붙여 안쪽 편집 영역보다 먼저 받는다.
  el.addEventListener('drop', blockFiles, true);
  el.addEventListener('paste', blockFiles, true);
  guarded = el;
});

/** 사건에 들어 있는 파일 목록. 붙여 넣기는 `clipboardData`, 끌어 놓기는 `dataTransfer`에 있다. 파일이 없으면 빈 배열. */
function filesOf(event: Event): File[] {
  const withFiles = event as { clipboardData?: DataTransfer | null; dataTransfer?: DataTransfer | null };
  const files = withFiles.clipboardData?.files ?? withFiles.dataTransfer?.files;
  return files === undefined ? [] : Array.from(files);
}

/**
 * 파일이 들어 있는 `drop`·`paste`를 잡아 본문에 넣지 않는다(FR-ATT-06, FR-POST-09).
 * 이미지는 FR-POST-09의 문구, 그 밖의 파일은 첨부 칸을 가리키는 문구를 보인다. 파일이 없는 붙여 넣기(텍스트)는 그대로 둔다.
 */
function blockFiles(event: Event): void {
  const files = filesOf(event);
  if (files.length === 0) return;
  event.preventDefault();
  event.stopPropagation();
  const hasImage = files.some((file) => file.type.startsWith('image/'));
  notify.error(hasImage ? IMAGE_BLOCKED_MESSAGE : FILE_BLOCKED_MESSAGE);
}

// 화면의 값이 편집기의 값과 다를 때만 넣는다(같으면 호출하지 않는다 — 편집 중 커서가 튄다).
watch(
  () => props.modelValue,
  (value) => {
    if (editor !== null && value !== editor.getMarkdown()) editor.setMarkdown(value);
  },
);

onBeforeUnmount(() => {
  // 리스너를 떼지 않으면 화면이 다시 뜰 때 같은 사건에 알림이 두 번 뜬다.
  guarded?.removeEventListener('drop', blockFiles, true);
  guarded?.removeEventListener('paste', blockFiles, true);
  guarded = null;
  editor?.destroy();
  editor = null;
});
</script>

<template>
  <div ref="root"></div>
</template>
