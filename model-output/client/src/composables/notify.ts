import { reactive } from 'vue';

/** 알림이 화면에 머물 시간(ms). v-snackbar의 timeout에 그대로 넘긴다. */
const TIMEOUT_MS = 4000;

const notify = reactive({
  message: '',
  /** v-snackbar의 color. success·error만 쓴다. */
  color: 'success',
  visible: false,
  timeout: TIMEOUT_MS,
  success(message: string): void {
    show(message, 'success');
  },
  error(message: string): void {
    show(message, 'error');
  },
});

function show(message: string, color: string): void {
  notify.message = message;
  notify.color = color;
  notify.visible = true;
}

/** 전역 알림 하나(04-screens §1). App.vue의 v-snackbar가 이 상태를 읽고 쓴다. */
export function useNotify(): typeof notify {
  return notify;
}
