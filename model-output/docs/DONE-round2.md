# 완료 보고 — I-4.1 동시 요청 결함 정정 (2차)

- 작성일 2026-12-06 · WBS `docs/WBS-impl.md`의 I-4.1 행
- **1차 완료 보고는 `docs/DONE-round1.md`**에 있다(서버·화면·통합까지 15개 작업과 그때 실행 결과). 이 파일은 그 뒤에 추가된 정정(I-4.1)만 적는다.
- 정정의 근거는 `docs/impl-spec/05-plan.md` §3의 2026-10-25 행 두 개(FR-AUTH-05·FR-POST-06)와 `docs/impl-spec/03-api.md` §3·§5, `docs/impl-spec/02-data-model.md` §5다.

## 1. 고친 것

| 요구사항 | 결함 | 고친 곳 |
|---|---|---|
| FR-AUTH-05 | 실패 4번 뒤 같은 키의 로그인을 20개 동시에 보내면 20개가 **모두** 거부 판정을 함께 통과해 비밀번호를 대조했다. 5번을 넘어 거부당해야 할 시도가 401로 답했다 | `server/src/lib/rateLimit.ts`에 `withKey(key, fn)`(키마다 Promise 사슬, 대기자가 없어지면 키를 지운다). `routes/auth.ts` 로그인의 **거부 판정 → 사용자 조회 → 비밀번호 대조 → 실패 기록**을 그 사슬 안으로 넣었다. 다른 키는 기다리지 않는다 |
| FR-POST-06 · FR-PERM-04 | 글 수정·삭제·재분류가 **읽기(판정)와 저장을 서로 다른 문장·연결**로 했다. 같은 글을 대상으로 한 삭제와 수정이 겹칠 때 순서가 정해지지 않았다 | `server/src/repositories/posts.ts`에 `findPostForUpdate`를 더하고(`for update of p`로 글 행만 잠근다), `routes/posts.ts`(PATCH·DELETE)와 `routes/admin.ts`(재분류)를 `withTx` 안에서 **잠금 → 판정 → 저장** 순서로 바꿨다. 저장 세 문장(`updatePost`·`recategorizePost`·`softDeletePost`)의 `deleted_at is null`은 1차 코드부터 있었고 그 규칙을 저장소 단위 테스트로 고정했다 |
| (그 안에서 새로 찾은 결함) | 위 잠금을 `posts ⋈ categories ⋈ users`를 조인한 **한 문장**에 `for update of p`로 붙였더니, 재분류로 `category_id`(조인 열쇠)가 바뀌어 커밋된 뒤에 잠을 기다린 읽기가 **0행**이 됐다. 존재하고 삭제되지도 않은 글이 404가 됐다 | 글 행만 잠그는 문장 + 같은 트랜잭션의 `findPost` 읽기(두 문장)로 나눴다. 실측 비교(조인 한 문장 = 0행 / 두 문장 = 바뀐 카테고리 읽기)와 이유는 `docs/decisions.md` I-4.1 |

## 2. 테스트 결과 (2026-12-06 이 세션에서 실제로 실행)

| 명령 | 결과 |
|---|---|
| `npm run typecheck` | 통과 — 서버 `tsc --noEmit`, 클라이언트 `vue-tsc --noEmit`, e2e `tsc -p tsconfig.e2e.json --noEmit` |
| `npm test` | 통과 — 서버 **141 / 141**(1차 132 + 9. `auth` 20(+2) · `posts` 29(+7) · `search` 32 · `admin` 20 · `categories` 15 · `db` 8 · `static` 12 · `health` 5), 클라이언트 **6 / 6** |
| `npm run test:e2e` | 통과 — **72 / 72**(desktop 66 + `@narrow` 6, 1.0분). 끝나고 4000·5173 리스너 없음 확인 |
| `bash scripts/smoke.sh` | 통과 — **52개 확인, 종료 코드 0**. `PORT=4101 APP_ORIGIN=http://localhost:4101 npm start`로 띄운 운영 모드 서버에서 `BASE_URL=http://localhost:4101`로 실행(다른 에이전트와 4000을 비켜간다) |
| 운영 모드 실_HTTP 점검(한 번용 스크립트, 커밋 안 함) | 위 동시 결함을 **운영 서버에 실제 HTTP로** 재현·확인: 실패 4번 뒤 같은 키 로그인 20개를 동시에 → **401 1개 + 429 19개**, 그 동안 다른 이메일 로그인 **200**, 맞는 비밀번호 재시도 **429**. 같은 글 동시 삭제 20라운드 → **매번 204 하나 + 404 하나**, 상세 **404** 20/20 |

새 테스트 9건(이름에 ID가 있다): `auth.test.ts` 2건(동시 20개 401/429 · 같은 키 직렬화 동안 다른 이메일 200), `posts.test.ts` 7건(동시 삭제 · 동시 수정/삭제 · 동시 재분류/삭제 각 20번 반복, 삭제된 글의 저장소 세 함수, `findPostForUpdate` 잠금, 삭제 요청의 잠금 대기 관찰).

## 3. 변형 확인 (고친 것이 판정에 쓰이는 것을 확인)

| 변형 | 결과 |
|---|---|
| M1 `withKey`가 직렬화하지 않게 한다 | `auth` 동시 2건 **실패**(401이 20개가 된다) |
| M2 `findPostForUpdate`가 `for update of p`를 빼고 읽는다 | 잠금 테스트 3건(`findPostForUpdate` 잠금 · 카테고리 바뀜 동안 놓치지 않음 · 삭제 요청의 잠금 대기) **실패**. HTTP 동시 테스트는 통과(아래 M7 이유와 같다) |
| M3 `findPostForUpdate`를 조인 한 문장으로 되돌린다(1차 모양) | `FR-PERM-04 재분류와 삭제를 동시에…` · `다른 요청이 카테고리를 바꾸는 동안에도…` **실패**(삭제되지 않은 글에 404) |
| M4 `softDeletePost`에서 `deleted_at is null`을 뺀다 | `FR-POST-06 저장소: 삭제한 글에는…` **실패** |
| M5 `updatePost`에서 `deleted_at is null`을 뺀다 | 같은 저장소 테스트 **실패** |
| M6 `recategorizePost`에서 `deleted_at is null`을 뺀다 | 같은 저장소 테스트 **실패** |
| M7 라우트가 `findPost`로 읽고 잠그지 않는다(저장소는 그대로) | `FR-POST-06 삭제 요청은 글 행을 잠근 뒤 판정한다…` **실패** |
| 원복 | 서버 `posts` 29 + `auth` 20 = 49건 전부 통과 |

**솔직하게 적는 한계**: HTTP 동시 테스트(204/404 개수)는 잠금을 없애도 통과한다(M2·M7). PostgreSQL이 UPDATE에서 행을 잠그고 조건을 다시 검사하므로 저장 문의 `deleted_at is null`이 대신 승자를 정하기 때문이다. 그래서 **순서(잠금) 자체를 고정하는 테스트**를 따로 뒀고(M2·M7에서 실패한다) 그 이유는 `docs/decisions.md` I-4.1에 있다.

## 4. 남은 문제

1. `docs/DONE-round1.md` §4의 남은 문제 7개는 **그대로 유효하다**(사람 확인 10행, `npm audit` 경고, 운영 모드 `Secure` 쿠키, e2e 포트·DB 독점, 개발 DB `board`에 남은 이전 스모크 카테고리 3개, 범위 밖 기능, 진척률 줄은 조정자 갱신).
2. 같은 키의 로그인은 직렬화되므로 **같은 키에서 시도가 늘면 응답이 순차로 쌓인다**(scrypt 한 번 ≈ 30ms, 20개 ≈ 0.7초). 다른 키는 영향을 받지 않는다. 거부 중인 키는 사슬 앞에서 곧 429로 답한다.
3. `xmin`으로 행 변경 횟수를 보는 판정은 **스크래치·테스트 DB**에서 의미 있다(트랜잭션 번호가 단위). 운영 DB의 다른 작업과 섞이지는 않지만, 이 값에 기대는 **기능**은 만들지 않았다(테스트 전용).
4. 테스트는 한 프로세스에서 `Promise.all`로 보낸 동시 요청이다. 여러 프로세스·여러 인스턴스로 늘어난 시도 제한은 메모리가 아니라 별도 저장소를 써야 한다(00-overview §4의 "메모리 Map" 그대로 — 이번 정정도 그 범위 안이다).

## 5. 다시 확인하는 명령

```sh
npm run typecheck && npm test            # 서버 141 · 클라이언트 6
npm run test:e2e                          # 72개 (board_e2e·4000·5173를 독점한다)
npm run build && PORT=4101 APP_ORIGIN=http://localhost:4101 npm start   # 다른 터미널
BASE_URL=http://localhost:4101 bash scripts/smoke.sh                    # 52개 확인
```
