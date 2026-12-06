import { http } from './client';
import type { Attachment, AttachmentPolicy } from './types';

/**
 * 첨부 파일 엔드포인트(03-api §9, 04-screens §1). 요청 본문은 **파일 바이트 그대로**이고
 * `Content-Type: application/octet-stream`이다(서버는 `express.raw`로 받는다 — multipart 라이브러리 없음).
 * 내려받기는 이 파일의 함수를 쓰지 않고 `attachmentUrl()`이 만든 주소로 링크를 건다(글 보기와 같은 권한).
 */

/** 03-api §9 7번: 한도·개수·허용 확장자(누구나). 화면은 이 값으로 미리 검사하고 안내 문구를 만든다. */
export async function getPolicy(): Promise<AttachmentPolicy> {
  const { data } = await http.get<AttachmentPolicy>('/attachments/policy');
  return data;
}

/**
 * 03-api §9의 추가. `filename`은 **쿼리로** 보내고(서버가 `checkFilename`으로 검사한다) 본문은 바이트로 보낸다.
 * 실패는 400(형식·크기·0바이트: `details.path`가 `filename`·`file`), 401, 403, 404, 409(개수 한도) — 모두 `ApiError`.
 */
export async function uploadAttachment(postId: number, file: File): Promise<Attachment> {
  const { data } = await http.post<Attachment>(
    `/posts/${postId}/attachments`,
    // axios는 `File`(Blob)을 그대로 본문으로 보낸다. JSON으로 바꾸지 않도록 형식을 명시한다.
    file,
    {
      params: { filename: file.name },
      headers: { 'Content-Type': 'application/octet-stream' },
    },
  );
  return data;
}

/** 204(FR-ATT-02). 그 글의 첨부가 아니면 404, 소유자가 아니면 403(ApiError). 글의 수정일은 바뀌지 않는다. */
export async function deleteAttachment(postId: number, attachmentId: number): Promise<void> {
  await http.delete(`/posts/${postId}/attachments/${attachmentId}`);
}

/**
 * 내려받기 링크용 문자열(FR-ATT-05). `/api`를 포함해 적는다(axios 인스턴스의 `baseURL`을 거치지 않는다).
 * 어떤 형식이든 서버는 `attachment` + `application/octet-stream` + `nosniff`로 답하므로 브라우저 안에서 열리지 않는다(FR-ATT-06).
 */
export function attachmentUrl(postId: number, attachmentId: number): string {
  return `/api/posts/${postId}/attachments/${attachmentId}`;
}
