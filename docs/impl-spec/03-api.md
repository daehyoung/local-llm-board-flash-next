# 03. API 명세

## 1. 공통
- 모든 경로는 `/api`로 시작한다. 요청·응답은 JSON이다(`express.json({ limit: '1mb' })`). 예외는 첨부 파일 올리기(요청 본문이 파일 바이트)와 내려받기(응답이 파일 바이트)뿐이다(§9).
- 인증은 쿠키 `sid`(01-permissions.md §4). 변경 요청은 `Origin` 검사를 통과해야 한다(NFR-SEC-03).
- 오류 응답: `{ "error": { "code": "FORBIDDEN", "message": "권한이 없습니다.", "details"?: [{ "path": "title", "message": "..." }] } }`

| HTTP | code | 언제 |
|---|---|---|
| 400 | `VALIDATION_ERROR` | zod 검증 실패(`details`에 항목별 이유, NFR-SEC-06), 잘못된 JSON |
| 401 | `UNAUTHENTICATED` | 로그인 필요, 로그인 실패 |
| 403 | `FORBIDDEN` | 권한 없음, Origin 불일치, 비활성 계정의 로그인 |
| 404 | `NOT_FOUND` | 없거나 삭제된 리소스, 없는 `/api` 경로 |
| 409 | `CONFLICT` | 이메일 중복, 이름 중복, 하위·글이 있는 카테고리 삭제, 마지막 관리자 보호 |
| 429 | `RATE_LIMITED` | 로그인 시도 제한 (FR-AUTH-05) |
| 500 | `INTERNAL` | 그 밖의 오류. 응답에 스택을 넣지 않고 서버 로그에만 남긴다 |

- `lib/errors.ts`: `class AppError(status, code, message, details?)`. 라우트는 `throw`한다(Express 5는 async 오류를 에러 미들웨어로 넘긴다).
- 페이지 응답: `{ "items": [...], "page": 1, "size": 20, "total": 134 }`. `page`는 1부터, `size`는 1~50(기본 20).
- `GET /api/health` → `{ "ok": true }`

## 2. 응답 객체
```ts
type User = { id: number; email: string; displayName: string; role: 'user' | 'admin'; status: 'active' | 'disabled'; createdAt: string }
type Category = { id: number; parentId: number | null; name: string; sortOrder: number; writeRole: 'user' | 'admin'; children: Category[] }
type PostSummary = { id: number; title: string; excerpt: string; category: { id: number; name: string }
                     author: { id: number; displayName: string }; createdAt: string; updatedAt: string }
type PostDetail = Omit<PostSummary, 'excerpt'> & { bodyMd: string
                     permissions: { canEdit: boolean; canDelete: boolean; canRecategorize: boolean }
                     attachments: Attachment[] }                      // id 순 (§9)
type Attachment = { id: number; filename: string; sizeBytes: number; createdAt: string }
type AttachmentPolicy = { maxBytes: number; maxCount: number; extensions: string[] }
```

## 3. 인증 `routes/auth.ts`
| 메서드 경로 | 권한 | 요청 | 성공 | 실패 |
|---|---|---|---|---|
| POST `/api/auth/signup` | 누구나 | `{ email, password(8~128자), displayName(2~30자) }` | 201 `User`, 쿠키 설정 | 400, 409 |
| POST `/api/auth/login` | 누구나 | `{ email, password }` | 200 `User`, 쿠키 설정 | 401 "이메일 또는 비밀번호가 올바르지 않습니다.", 403 "비활성화된 계정입니다.", 429 |
| POST `/api/auth/logout` | 누구나 | — | 204, 세션 삭제, 쿠키 삭제 | — |
| GET `/api/auth/me` | 누구나 | — | 200 `User` | 401 |

- 금지 이름(`lib/reservedNames.ts`, FR-AUTH-06 — 요구사항 1.2, 2026-10-26 추가): **회원가입에만** 적용한다. 시드(첫 관리자, FR-ADM-05)는 이 검사를 하지 않는다 — 그래서 `lib/fields.ts`(가입과 시드가 같이 쓰는 규칙)에 넣지 않는다.
  - `normalizeName(s)` = `s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').replace(/\p{N}+$/u, '')` — 대소문자를 무시하고(전각 문자도 반각으로), 글자·숫자가 아닌 것(공백·기호)을 빼고, 끝의 숫자를 뺀다.
    `Admin`·`ad-min`·`admin01`·`ＡＤＭＩＮ`·`관리자 2` → 목록의 낱말과 같다. `badminton`·`administration`·`1admin` → 다르다.
  - `config.reservedAccountNames: string[]`: 환경 변수 `RESERVED_ACCOUNT_NAMES`를 쉼표로 나눠 `normalizeName`한 값(빈 값은 뺀다). 환경 변수가 없으면 00-overview §6의 기본 목록, 빈 문자열이면 빈 목록이다.
  - `isReservedName(value, list)` → `list.includes(normalizeName(value))`. 이메일은 마지막 `@` 앞부분을 검사한다.
  - 순서: zod 형식 검사(400) → 금지 이름 검사(400, details path `displayName` `사용할 수 없는 표시 이름입니다.` / path `email` `사용할 수 없는 이메일 아이디입니다.` — 둘 다 걸리면 두 항목 모두) → 이메일 중복(409).
- 비밀번호(`lib/password.ts`, NFR-SEC-01): `crypto.scrypt`, 사용자별 16바이트 salt, N=16384 r=8 p=1, 64바이트.
  저장 형식 `scrypt$16384$8$1$<salt base64>$<hash base64>`. 비교는 `timingSafeEqual`.
- 세션(`lib/session.ts`, NFR-SEC-02): 토큰 `crypto.randomBytes(32).toString('base64url')`, DB에는 SHA-256 hex, 만료 `SESSION_TTL_DAYS`(FR-AUTH-04).
  쿠키 `sid`: `httpOnly`, `sameSite: 'lax'`, `secure: NODE_ENV === 'production'`, `path: '/'`, `maxAge`.
- 로그인에 성공하면 `deleteExpiredSessions`를 호출한다.
- 시도 제한(`lib/rateLimit.ts`, 메모리 Map, `createApp`마다 새로 만든다): 키 `ip + ':' + email(소문자)`. 키마다 **실패 시각 목록**을 둔다.
  실패를 기록할 때, 그 시각에서 거슬러 15분 안의 실패가 5번이 되면 **그 시각부터 15분 동안** 그 키의 로그인은 비밀번호가 맞아도 429다.
  창은 판정 시점에서 거슬러 세는 rolling 창이다(첫 실패에서 시작하는 고정 창이 아니다 — 고정 창은 창 경계에 걸친 5번을 놓치고 거부 기간이 15분보다 짧아진다).
  **성공해도 실패 기록을 지우지 않는다**(요구사항은 15분 안의 실패 횟수만 센다 — 사이에 성공이 있어도 5번이면 거부한다). 거부된 시도(429)는 실패로 세지 않는다.
  30분보다 오래된 실패 시각은 버려도 된다.
  **같은 키의 로그인은 한 번에 하나씩 처리한다**(2026-10-25 정정): 거부 판정 → 사용자 조회 → 비밀번호 대조 → 실패 기록을 키 단위 직렬화 안에서 한다
  (`rateLimit.ts`의 `withKey(key, fn)` — 키마다 Promise 사슬, 사슬이 비면 키를 지운다). 판정과 기록 사이에 조회·대조를 기다리므로, 직렬화하지 않으면
  동시에 보낸 시도들이 함께 판정을 통과해 5번을 넘어 비밀번호를 대조한다. 다른 키의 로그인은 서로 기다리지 않는다.

## 4. 카테고리 `routes/categories.ts`, `routes/admin.ts`
| 메서드 경로 | 권한 | 요청 | 성공 | 실패 |
|---|---|---|---|---|
| GET `/api/categories` | 누구나 | — | 200 `Category[]` (최상위 배열, 각자 `children`, 모두 `sortOrder` 순) | — |
| POST `/api/admin/categories` | 관리자 | `{ name(1~30자), parentId?: number \| null, writeRole?: 'user' \| 'admin' }` | 201 `Category` | 400(깊이 초과·상위 없음), 409 |
| PATCH `/api/admin/categories/:id` | 관리자 | `{ name?, writeRole? }` (하나 이상) | 200 `Category` | 404, 409 |
| PUT `/api/admin/categories/order` | 관리자 | `{ parentId: number \| null, orderedIds: number[] }` — 그 상위의 자식 id를 빠짐없이 한 번씩 | 204 | 400(집합 불일치) |
| DELETE `/api/admin/categories/:id` | 관리자 | — | 204 | 404, 409 "하위 카테고리나 글이 있어 삭제할 수 없습니다." |
| POST `/api/admin/categories/:id/move-posts` | 관리자 | `{ targetCategoryId }` (자기 자신 불가) | 200 `{ moved: number }` | 400, 404 |

## 5. 게시글 `routes/posts.ts`, `routes/admin.ts`
| 메서드 경로 | 권한 | 요청 | 성공 | 실패 |
|---|---|---|---|---|
| GET `/api/posts` | 누구나 | 쿼리: §6 | 200 페이지 `PostSummary` | 400 |
| GET `/api/posts/:id` | 누구나 | — | 200 `PostDetail` | 404 |
| POST `/api/posts` | 회원 | `{ categoryId, title(1~200자), bodyMd(1~100,000자) }` | 201 `PostDetail` | 400, 401, 403(쓰기 권한), 404(카테고리) |
| PATCH `/api/posts/:id` | 소유자 | `{ categoryId?, title?, bodyMd? }` (하나 이상) | 200 `PostDetail` | 400, 401, 403, 404 |
| DELETE `/api/posts/:id` | 소유자·관리자 | — | 204 (`deleted_at = now()`) | 401, 403, 404 |
| PATCH `/api/admin/posts/:id/category` | 관리자 | `{ categoryId }` | 200 `PostDetail` (`updatedAt` 그대로) | 401, 403, 404 |

- 제목과 본문은 `trim()` 후 길이를 검사한다(FR-POST-07). `bodyMd`가 바뀌면 `body_text = toPlainText(bodyMd)`도 바꾼다.
- `PATCH /api/posts/:id`: 소유자가 아니면 403. 그다음 **수정 후 카테고리**(`categoryId ?? 현재`)에 `canWriteCategory`가 거짓이면 403(FR-PERM-05).
- `toPlainText` (`lib/markdown.ts`): `remove-markdown`으로 기호를 지우고 연속 공백을 하나로 줄인다.
- **글 변경은 잠근 뒤 판정하고 저장한다**(2026-10-25 정정): `PATCH /api/posts/:id`, `DELETE /api/posts/:id`, `PATCH /api/admin/posts/:id/category`는
  `withTx` 안에서 `findPostForUpdate`(글 행을 `FOR UPDATE OF p`로 잠그고 삭제 글은 제외)로 읽은 뒤 권한을 판정하고 저장한다. 저장 문
  (`updatePost`·`recategorizePost`·`softDeletePost`)의 조건에도 `deleted_at IS NULL`을 넣는다. 잠금을 기다린 요청이 삭제된 글을 만나면 404다.
  잠그지 않으면 수정과 삭제가 동시에 올 때 삭제된 글이 바뀌고, 같은 글을 동시에 두 번 지우면 둘 다 204가 된다(FR-POST-06).

## 6. 검색 — `GET /api/posts` (`lib/search.ts` 순수 함수 + `repositories/posts.ts searchPosts`)
| 파라미터 | 값 | 기본 |
|---|---|---|
| `q` | 0~100자 | 없음 |
| `field` | `all`(제목+본문) / `title` / `author` | `all` |
| `categoryId` | 정수. 최상위면 그 하위 카테고리 글도 포함 (FR-POST-01) | 없음 |
| `from`, `to` | `YYYY-MM-DD` (KST 날짜, 양 끝 포함, FR-SRCH-04) | 없음 |
| `sort` | `latest` / `relevance` | `latest` |
| `page`, `size` | §1 | 1, 20 |

`lib/search.ts`의 `buildSearch(params, childIds)`가 WHERE 조각·값 배열·ORDER BY를 만든다. 값은 모두 `$n` 파라미터다.
1. `q`를 trim하고 공백으로 나눠 단어 목록을 만든다. **단어 수를 자르지 않는다**(`q`가 100자 이하라 단어 수도 그 안이다. 일부만 쓰면 FR-SRCH-02 "모두 들어 있는 글만"을 어긴다). 모든 단어는 AND로 묶는다(FR-SRCH-02).
2. LIKE 패턴: 단어의 `\`, `%`, `_` 앞에 `\`를 붙이고 `%단어%`로 감싼다. 조건은 `ILIKE $n ESCAPE '\'`.
   이렇게 하면 `"`, `*`, `(`, `%`, `_`가 든 검색어도 그 문자 그대로 찾는다(FR-SRCH-08).
3. `field=all`: 단어마다 `(p.title ILIKE $n ESCAPE '\' OR p.body_text ILIKE $n ESCAPE '\')`.
   `field=title`: 단어마다 `p.title ILIKE $n ESCAPE '\'`. `field=author`: `q` 전체로 `u.display_name ILIKE $n ESCAPE '\'`.
4. 항상 `p.deleted_at IS NULL`. `categoryId`: `p.category_id = ANY($n::bigint[])` (그 id와 자식 id들).
   `from`: `p.created_at >= $n` (from 00:00 KST = 전날 15:00 UTC), `to`: `p.created_at < $n` (to 다음 날 00:00 KST). KST = UTC+9.
5. 정렬: `sort=relevance`이고 `q`가 있고 `field`가 `author`가 아니면, 단어마다 점수를 더해 내림차순.
   단어 점수 = `(CASE WHEN p.title ILIKE <패턴> ESCAPE '\' THEN 3 ELSE 0 END)`
   `+ LEAST(10, (length(lower(p.body_text)) - length(replace(lower(p.body_text), <소문자 단어>, ''))) / length(<소문자 단어>))`
   (제목에 있으면 3점, 본문 등장 횟수는 최대 10점). 동점은 `p.created_at DESC, p.id DESC`.
   그 밖에는 `ORDER BY p.created_at DESC, p.id DESC`.
6. `total`은 같은 WHERE로 `COUNT(*)`한다. 목록은 `LIMIT $n OFFSET $n`.
7. 발췌(`makeExcerpt(bodyText, terms)`, FR-SRCH-06): 첫 단어가 처음 나오는 위치(대소문자 무시)의 앞 40자부터 160자.
   잘린 쪽에 `…`를 붙인다. `q`가 없거나 못 찾으면 앞 160자.

## 7. 관리자 — 사용자 `routes/admin.ts`
| 메서드 경로 | 권한 | 요청 | 성공 | 실패 |
|---|---|---|---|---|
| GET `/api/admin/users` | 관리자 | 쿼리 `q`(이메일·표시 이름 부분 일치), `page`, `size` | 200 페이지 `User` (가입일 최신순) | 401, 403 |
| PATCH `/api/admin/users/:id` | 관리자 | `{ role?, status? }` (하나 이상) | 200 `User` | 404, 409 |

- 409: 바꾼 결과 활성 관리자가 0명이 되는 경우, 자기 자신을 `disabled`로 바꾸는 경우(FR-ADM-04).
- `status`를 `disabled`로 바꾸면 같은 트랜잭션에서 `deleteSessionsOfUser(id)`를 호출한다(FR-ADM-03).
- 역할·상태 변경은 `withTx` 안에서 한다. **먼저 `lockActiveAdmins`로 활성 관리자 행을 `FOR UPDATE`로 잠근 뒤** 바꾼 결과의 활성 관리자 수를 판정한다.
  잠그지 않고 세면, 두 관리자가 동시에 서로를 강등할 때 둘 다 통과해 활성 관리자가 0명이 된다. 잠그면 뒤 요청이 기다렸다가 409가 된다.

## 8. 운영 모드 정적 파일 (`NODE_ENV=production`)
`express.static(client/dist)`를 등록하고, 그 뒤에 `/api`로 시작하지 않는 GET 요청에 `index.html`을 보내는 미들웨어를 둔다.
Express 5에서는 `'*'` 경로 문자열이 동작하지 않으므로 `app.use((req, res, next) => ...)` 안에서 조건으로 검사한다.

## 9. 첨부 파일 `routes/attachments.ts` (요구사항 1.1 FR-ATT-01~07, 2026-10-26 추가 — 05-plan §3)
| 메서드 경로 | 권한 | 요청 | 성공 | 실패 |
|---|---|---|---|---|
| GET `/api/attachments/policy` | 누구나 | — | 200 `AttachmentPolicy` | — |
| POST `/api/posts/:id/attachments?filename=<이름>` | 소유자 | 본문 = 파일 바이트, `Content-Type: application/octet-stream` | 201 `Attachment` | 400, 401, 403, 404, 409 |
| DELETE `/api/posts/:id/attachments/:attachmentId` | 소유자 | — | 204 | 401, 403, 404 |
| GET `/api/posts/:id/attachments/:attachmentId` | 누구나 | — | 200 파일 바이트(내려받기) | 404 |

1. `lib/attachments.ts`(순수 함수): `ATTACHMENT_EXTENSIONS`(요구사항 FR-ATT-04 목록 그대로, 소문자: pdf, txt, md, csv, doc, docx, xls, xlsx, ppt, pptx, hwp, hwpx, png, jpg, jpeg, gif, webp, zip, 7z), `checkFilename(name)` → 거부 이유 문자열 또는 `null`, `formatSize(bytes)`.
   - 파일 이름은 `trim()` 뒤 1~255자. `/`, `\`, 제어 문자(U+0000~U+001F, U+007F)가 있으면 거부한다. 마지막 `.` 뒤가 확장자이고, `.`이 없거나 `.` 앞이 비어 있으면(`.pdf`) 거부한다. 확장자는 소문자로 바꿔 목록과 비교한다.
   - 거부 문구: 길이 `파일 이름은 1~255자여야 합니다.` · 문자 `파일 이름에 쓸 수 없는 문자가 있습니다.` · 확장자 `허용하지 않는 파일 형식입니다(허용: pdf, txt, md, csv, doc, docx, xls, xlsx, ppt, pptx, hwp, hwpx, png, jpg, jpeg, gif, webp, zip, 7z).`
   - `formatSize`: 1024 미만이면 `500B`, 1024×1024 미만이면 KB, 그 밖은 MB. 소수 첫째 자리까지 반올림하고 `.0`은 뗀다(`1.5KB`, `10MB`, `1MB`).
2. 설정: `config.attachmentMaxBytes`(`ATTACHMENT_MAX_BYTES`, 기본 10485760), `config.attachmentMaxCount`(`ATTACHMENT_MAX_COUNT`, 기본 5). 둘 다 양의 정수(zod `coerce`).
3. 올리기 순서:
   ① `requireAuth`(401).
   ② 본문 파서 `express.raw({ type: 'application/octet-stream', limit: config.attachmentMaxBytes })`를 이 라우트에만 붙인다. 크기를 넘으면 파서가 `type === 'entity.too.large'` 오류를 낸다. 파서를 감싼 미들웨어가 그 오류를
      `AppError(400, 'VALIDATION_ERROR', '파일이 너무 큽니다.', [{ path: 'file', message: '파일이 너무 큽니다(최대 ' + formatSize(max) + ').' }])`로 바꾼다(전역 핸들러의 "1MB 제한" 문구로 가지 않게).
   ③ 형식(400): `id`, 쿼리 `filename`(`checkFilename`, details path `filename`), 본문이 `Buffer`이고 길이가 1 이상(아니면 path `file` `빈 파일은 올릴 수 없습니다.`). `Content-Type`이 다르면 본문이 `Buffer`가 아니므로 같은 400이다.
   ④ `withTx`: `findPostForUpdate`(없거나 삭제 404) → `postPermissions(actor, post).canEdit`가 거짓이면 403 → `countAttachments`가 한도 이상이면 409 `CONFLICT` `첨부 파일은 글당 N개까지입니다.` → `createAttachment` → 201.
   글 행을 잠근 뒤 세므로, 같은 글에 동시에 올려도 한도를 넘지 않는다. 글의 `updated_at`은 바꾸지 않는다(FR-ATT-01).
4. 삭제: `requireAuth` → `withTx`: `findPostForUpdate`(404) → `canEdit`(403) → `deleteAttachment(client, postId, attachmentId)`가 false면 404(details path `attachmentId` — 다른 글의 첨부 id도 404) → 204. `updated_at`은 바꾸지 않는다.
5. 내려받기: `findPost`(없거나 삭제 404, FR-ATT-07) → `findAttachmentData(db, postId, attachmentId)`(`null`이면 404) →
   `res.attachment(filename)`(Content-Disposition `attachment; filename="…"; filename*=UTF-8''…` — 한글 이름도 그대로) 다음에
   `Content-Type: application/octet-stream`(`res.attachment`가 확장자로 정한 형식을 덮어쓴다), `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`를 설정하고 `res.send(data)`.
   어떤 형식도 브라우저 안에서 열리지 않는다(FR-ATT-06). GET이라 `Origin` 검사에 걸리지 않는다.
6. `GET /api/posts/:id`는 `listAttachments` 결과를 `attachments`로 담는다. 목록·검색 응답(`PostSummary`)에는 넣지 않는다.
7. `GET /api/attachments/policy`: `{ maxBytes: config.attachmentMaxBytes, maxCount: config.attachmentMaxCount, extensions: ATTACHMENT_EXTENSIONS }`.
   화면은 이 값으로 미리 검사하고 안내 문구를 만든다. 확장자 목록을 클라이언트에 다시 적지 않는다.
