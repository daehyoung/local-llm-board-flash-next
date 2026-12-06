/**
 * 날짜 표시(04-screens §1). 서버가 준 ISO(UTC)를 한국 시간으로 읽는다(FR-SRCH-04의 기간도 KST 날짜다).
 */

/** 인스턴스를 만들어 두면 같은 화면에서 목록 여러 개를 보여 줘도 포맷터를 새로 만들지 않는다. */
const kstFormat = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** ISO 문자열 → `2026. 12. 6. 오후 4:13` 같은 한국어 KST 표시. 읽을 수 없는 값은 원문을 돌려준다. */
export function formatKst(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return kstFormat.format(date);
}
