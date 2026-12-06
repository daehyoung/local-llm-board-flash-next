# 04. 화면과 클라이언트

## 1. 구성
- `plugins/vuetify.ts`: `createVuetify()`와 `@mdi/font/css/materialdesignicons.css`. 컴포넌트는 `vite-plugin-vuetify`가 자동 import한다.
- `vite.config.ts`: `server.proxy = { '/api': 'http://localhost:4000' }`, `resolve.alias['@'] = src`.
- `api/client.ts`: `axios.create({ baseURL: '/api' })`. 응답 오류에서 `error.response.data.error`를 꺼내 `ApiError(status, code, message)`로 바꿔 던진다.
  401을 받으면 `auth` 스토어의 사용자를 비운다.
- `api/types.ts`: 03-api.md §2의 타입. `api/auth.ts`, `api/categories.ts`, `api/posts.ts`, `api/admin.ts`, `api/attachments.ts`는 엔드포인트마다 함수 하나.
- `api/attachments.ts`(03-api §9): `getPolicy()`, `uploadAttachment(postId, file)` = `client.post(`/posts/${postId}/attachments`, file, { params: { filename: file.name }, headers: { 'Content-Type': 'application/octet-stream' } })`,
  `deleteAttachment(postId, attachmentId)`, `attachmentUrl(postId, attachmentId)` → `/api/posts/${postId}/attachments/${attachmentId}`(내려받기 링크용 문자열).
- `utils/files.ts`: `extensionOf(name)`, `formatSize(bytes)`(03-api §9 1번과 같은 규칙), `checkFile(file, policy)` → 거부 이유 또는 `null`(확장자·크기·0바이트).
- `stores/auth.ts`(Pinia): `user`, `loaded`, `fetchMe()`, `login()`, `signup()`, `logout()`, `isAdmin` getter.
  `main.ts`에서 앱을 마운트하기 전에 `fetchMe()`를 한 번 기다린다(401이면 비회원).
- `stores/categories.ts`: 트리 캐시, `load(force?)`, `flat`(id → {name, parentName, writeRole}) getter, `writable(user)`(쓰기 가능한 카테고리 목록).
- 전역 알림: `App.vue`의 `v-snackbar` 하나와 `useNotify()` 컴포저블(`success(msg)`, `error(msg)`).
- 날짜 표시: `utils/date.ts formatKst(iso)` — `Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' })`.

## 2. 라우트 (`router/index.ts`)
| 경로 | 화면 | meta |
|---|---|---|
| `/` | PostListView — 목록·검색 | |
| `/posts/new` | PostEditView (작성, 쿼리 `categoryId`가 있으면 미리 선택) | `requiresAuth` |
| `/posts/:id` | PostDetailView | |
| `/posts/:id/edit` | PostEditView (수정) | `requiresAuth` |
| `/login`, `/signup` | LoginView, SignupView (성공하면 쿼리 `redirect` 또는 `/`) | |
| `/admin/categories` | admin/CategoryAdminView | `requiresAdmin` |
| `/admin/users` | admin/UserAdminView | `requiresAdmin` |
| `/:pathMatch(.*)*` | NotFoundView | |

가드: `requiresAuth`인데 비회원이면 `/login?redirect=원래경로`. `requiresAdmin`인데 관리자가 아니면 `/`로 보내고 "권한이 없습니다." 알림.

## 3. 레이아웃 (`layouts/DefaultLayout.vue`, App.vue에서 사용)
- `v-app-bar`: 제목 "게시판"(→ `/`), 오른쪽에 비회원이면 [로그인][회원가입], 회원이면 표시 이름과 [글쓰기][로그아웃],
  관리자면 [관리] 메뉴(카테고리 관리, 사용자 관리).
- `v-navigation-drawer`: `CategoryTree`. 폭 960px 미만에서는 접히고 앱바의 메뉴 버튼으로 연다.
- `v-main` 안에 `<router-view>`.

## 4. 화면
### PostListView (`/`) — FR-POST-01, FR-SRCH-01~08
- 위: `PostSearchBar` — 검색어 작성(`v-text-field`, Enter로 검색), 대상 선택(전체/제목/작성자), 정렬 선택(최신순/관련도순),
  기간 선택(시작일·종료일 `v-text-field type="date"`), [검색] [초기화].
- 검색 조건은 모두 URL 쿼리(`q, field, categoryId, from, to, sort, page`)와 양방향으로 맞춘다. 쿼리가 바뀌면(`watch(route.query)`) 다시 조회한다.
- 목록: `v-list` 또는 `v-table` — 제목(`HighlightText`), 카테고리 칩, 작성자, 작성일, 발췌(`HighlightText`, 회색 두 줄, FR-SRCH-06).
  행을 고르면 `/posts/:id`. 결과가 없으면 "검색 결과가 없습니다."
- 아래: `v-pagination` (전체 페이지 = `ceil(total / size)`).

### PostDetailView (`/posts/:id`) — FR-POST-02, FR-PERM-06
- 제목, 카테고리 칩, 작성자, 작성일, 수정일(작성일과 다를 때만), `MarkdownViewer`.
- `permissions.canEdit` → [수정], `canDelete` → [삭제](확인 `v-dialog`: "이 글을 삭제할까요?"), `canRecategorize` → [분류 변경](카테고리 선택 `v-dialog`).
- 본문 아래 `첨부 파일 (N)`(첨부가 있을 때만, FR-ATT-05): 행마다 파일 이름 링크 `<a :href="attachmentUrl(post.id, a.id)" download>{{ a.filename }}</a>`(링크 문구는 파일 이름 그대로)와 크기(`formatSize`).
  이미지 첨부도 `<img>`로 보이지 않는다(FR-ATT-06). 상세 화면에는 첨부 삭제 버튼을 두지 않는다(수정 화면에서 한다).
- 404면 "글을 찾을 수 없습니다."와 [목록으로].

### PostEditView (`/posts/new`, `/posts/:id/edit`) — FR-POST-03~05, FR-POST-07~09
- 카테고리 선택(`v-select`, `writable(user)`만, 하위는 "상위 › 하위"로 표시), 제목 작성(`counter="200"`), `MarkdownEditor`, [저장] [취소].
- 저장 전 검사: 카테고리 선택, 제목 1~200자, 본문 비어 있지 않음. 서버 400의 `details`는 해당 필드 오류로 보인다.
- 수정 화면은 기존 글을 불러와 채운다. `permissions.canEdit`가 false면 상세로 돌려보낸다.
- 변경 여부(`dirty`)를 추적한다. `onBeforeRouteLeave`에서 dirty면 `window.confirm('저장하지 않은 내용이 있습니다. 나갈까요?')`,
  `beforeunload`에서도 막는다. 저장에 성공하면 dirty를 풀고 상세로 이동한다.
- 첨부 파일 영역(편집기 아래, FR-ATT-01~04, 2026-10-26 추가):
  - 안내 문구 `파일당 최대 {formatSize(maxBytes)}, 글당 {maxCount}개. 허용: pdf, txt, …`(`getPolicy()` 값으로). [파일 선택](`v-btn`)이 숨긴
    `<input type="file" multiple :accept="'.pdf,.txt,…'" aria-label="파일 첨부">`를 연다. 고른 뒤 input 값을 비운다(같은 파일을 다시 고를 수 있게).
  - 고른 파일마다 `checkFile`로 먼저 검사한다. 거부하면 `notify.error('<파일 이름>: <이유>')`를 보이고 목록에 넣지 않는다. 개수는 이미 있는 첨부와 대기 중인 파일을 합쳐 센다.
  - 작성(`/posts/new`): 고른 파일은 대기 목록에 둔다(이름, 크기, [빼기]). 대기 파일이 있으면 dirty다(FR-POST-08).
    [저장]하면 `createPost` 다음에 대기 파일을 차례로 `uploadAttachment`한다. 모두 성공하면 상세로 간다.
    하나라도 실패하면 `notify.error('첨부 파일 N개를 올리지 못했습니다: <이름> — <서버 메시지>')`를 보이고 dirty를 푼 뒤 `/posts/:id/edit`로 간다(글은 이미 저장됐다).
  - 수정(`/posts/:id/edit`): 고른 파일은 바로 올린다. 성공하면 목록에 더하고 `notify.success('첨부했습니다.')`.
    기존 첨부 행마다 [삭제](`aria-label="<파일 이름> 삭제"`) → `window.confirm('첨부 파일 "<파일 이름>"을(를) 삭제할까요?')` → `deleteAttachment` → 목록에서 뺀다(FR-ATT-02).
    첨부 변경은 바로 서버에 반영되므로 dirty에 넣지 않는다.
  - 파일 이름은 `{{ }}`로만 출력한다(NFR-SEC-04). 긴 이름은 줄을 바꿔(`word-break: break-all`) 360px에서 가로로 넘치지 않는다.

### LoginView / SignupView — FR-AUTH-01~05
- 로그인: 이메일, 비밀번호 작성, [로그인]. 실패 메시지는 서버 메시지를 그대로 보인다. 429면 "잠시 후 다시 시도하세요."
- 가입: 이메일, 표시 이름, 비밀번호, 비밀번호 확인 작성, [가입]. 비밀번호 확인 불일치는 화면에서 막는다.

### admin/CategoryAdminView — FR-CAT-01~06
- 트리 목록: 최상위마다 하위를 들여 쓴다. 각 행: 이름, 쓰기 권한 칩, [위로][아래로][수정][삭제], 최상위 행에는 [하위 추가].
- 위쪽 [최상위 추가]. 추가·수정은 `v-dialog`(이름, 쓰기 권한). 위로·아래로는 순서를 바꾼 `orderedIds`로 PUT 한다.
- 삭제 409면 "하위 카테고리나 글이 있어 삭제할 수 없습니다."와 함께 [글 일괄 이동] 대화상자(대상 카테고리 선택)를 연다.
- 변경 후 `categories` 스토어를 `load(true)` 한다.

### admin/UserAdminView — FR-ADM-01~04
- 검색어 작성 + `v-table`: 이메일, 표시 이름, 역할(`v-select` user/admin), 상태(`v-switch` 활성), 가입일. `v-pagination`.
- 바꾸면 즉시 PATCH. 409면 서버 메시지를 보이고 값을 되돌린다.

## 5. 컴포넌트
### MarkdownEditor.vue — `props: { modelValue: string, height?: string }`, `emits: ['update:modelValue']`
`<div ref="root">` 하나에 `onMounted`에서 편집기를 만든다(FR-POST-04, FR-POST-09).
```ts
import Editor from '@toast-ui/editor'
import '@toast-ui/editor/dist/toastui-editor.css'
import '@toast-ui/editor/dist/i18n/ko-kr'
import DOMPurify from 'dompurify'

editor = new Editor({
  el, height: props.height ?? '480px',
  initialEditType: 'wysiwyg', previewStyle: 'tab', hideModeSwitch: false,
  initialValue: props.modelValue, language: 'ko-KR',
  usageStatistics: false,                                   // NFR-SEC-07
  customHTMLSanitizer: (html: string) => DOMPurify.sanitize(html),
  hooks: { addImageBlobHook: () => { notify.error('이미지 업로드는 지원하지 않습니다.') } },   // 두 번째 방어. 이미지 파일만 이 훅을 거친다(아래 "파일 막기")
})
editor.on('change', () => emit('update:modelValue', editor.getMarkdown()))
```
- `watch(modelValue)`: 값이 `editor.getMarkdown()`과 다를 때만 `setMarkdown` (커서 튐 방지). `onBeforeUnmount`에서 `destroy()`.
- 파일 막기(FR-ATT-06, FR-POST-09 — 2026-10-26 추가): 라이브러리는 **이미지 파일만** `addImageBlobHook`으로 보낸다. 그 밖의 파일은 훅을 거치지 않는다.
  그래서 `root` 요소에 **capture 단계** `drop`·`paste` 리스너를 단다(`addEventListener(type, fn, true)` — 안쪽 편집 영역보다 먼저 받는다).
  `dataTransfer.files`(paste는 `clipboardData.files`)에 파일이 하나라도 있으면 `preventDefault()`·`stopPropagation()`하고,
  이미지(`type`이 `image/`로 시작)가 있으면 `'이미지 업로드는 지원하지 않습니다.'`, 아니면 `'파일은 아래 첨부 파일 칸에서 올려 주세요.'`를 알린다.
  파일이 없는 붙여 넣기(텍스트)는 그대로 둔다. `onBeforeUnmount`에서 리스너를 뗀다.
- 다크 테마와 mermaid는 넣지 않는다.

### MarkdownViewer.vue — `props: { source: string }`
- `Editor.factory({ el, viewer: true, initialValue: props.source, usageStatistics: false, customHTMLSanitizer: ... })` (타입이 있는 기본 export를 쓴다).
- `watch(source)` → `setMarkdown`. `onBeforeUnmount` → `destroy()`. `v-html`은 쓰지 않는다.

### HighlightText.vue — `props: { text: string, terms: string[] }`
- `text`를 검색어(대소문자 무시) 위치로 잘라 조각 배열을 만들고, 일치 조각은 `<mark>`, 나머지는 텍스트 노드로 렌더링한다.
  템플릿에서 `{{ }}`로만 출력한다(`v-html` 금지, NFR-SEC-04). 정규식을 쓰면 검색어의 특수문자를 이스케이프한다.

### CategoryTree.vue
- `v-list` + 최상위마다 `v-list-group`(하위가 있을 때). [전체] 항목 포함. 고르면 현재 쿼리를 유지한 채 `categoryId`만 바꾸고 `page`를 1로 한다.
