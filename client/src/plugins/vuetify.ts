import '@mdi/font/css/materialdesignicons.css';
import 'vuetify/styles';
import { createVuetify } from 'vuetify';
import { aliases, mdi } from 'vuetify/iconsets/mdi';

/** Vuetify 3. 컴포넌트는 vite-plugin-vuetify가 자동 import한다(04-screens §1). */
export default createVuetify({
  // Vuetify 3.13은 sets를 `{ [이름]: IconSet }`로 받는다(문서의 배열 예제는 이전 타입).
  icons: { defaultSet: 'mdi', aliases, sets: { mdi } },
  locale: { locale: 'ko' },
});
