import { describe, expect, it } from 'vitest';

import type { AttachmentPolicy } from '@/api/types';

import {
  EMPTY_FILE_MESSAGE,
  acceptAttribute,
  checkCount,
  checkFile,
  countLimitMessage,
  extensionMessage,
  extensionOf,
  formatSize,
  sizeLimitMessage,
} from './files';

/**
 * 첨부 파일을 고를 때의 화면 규칙(04-screens §1 `utils/files.ts`, 05-plan I-5.2).
 * 문구는 서버(`server/src/lib/attachments.ts`, 03-api §9 1번)가 `details`로 주는 문구와 **같은 문자열**이어야 한다.
 * 화면이 미리 막을 때와 서버가 거부할 때 사용자가 같은 이유를 읽기 때문이다.
 */

const MB = 1024 * 1024;
const POLICY: AttachmentPolicy = { maxBytes: MB, maxCount: 3, extensions: ['pdf', 'txt', 'png', 'zip'] };

describe('formatSize (03-api §9 1번의 사람이 보는 크기)', () => {
  it('FR-ATT-03 1024 미만은 B, 그 아래는 KB, 그 밖은 MB이고 소수 첫째 자리까지 적는다', () => {
    expect(formatSize(0)).toBe('0B');
    expect(formatSize(500)).toBe('500B');
    expect(formatSize(1023)).toBe('1023B');
    expect(formatSize(1536)).toBe('1.5KB');
    expect(formatSize(1024)).toBe('1KB'); // `.0`은 떼어 적는다.
    expect(formatSize(MB)).toBe('1MB');
    expect(formatSize(10 * MB)).toBe('10MB');
    expect(formatSize(Math.round(1.1766 * MB))).toBe('1.2MB');
  });

  it('FR-ATT-03 한도를 문구로 만들 때 같은 규칙을 쓴다', () => {
    expect(sizeLimitMessage(MB)).toBe('파일이 너무 큽니다(최대 1MB).');
    expect(sizeLimitMessage(10 * MB)).toBe('파일이 너무 큽니다(최대 10MB).');
  });
});

describe('extensionOf (FR-ATT-04 마지막 `.` 뒤)', () => {
  it('대소문자를 가리지 않고 소문자로 돌려준다', () => {
    expect(extensionOf('보고서.PDF')).toBe('pdf');
    expect(extensionOf('Photo.Jpeg')).toBe('jpeg');
    expect(extensionOf('  이름  .Md  ')).toBe('md');
  });

  it('확장자가 없는 이름과 `.`으로 시작하는 이름은 빈 값이다', () => {
    expect(extensionOf('noext')).toBe('');
    expect(extensionOf('.pdf')).toBe(''); // `.` 앞이 비어 있으면 거부 대상
    expect(extensionOf('')).toBe('');
    expect(extensionOf('   ')).toBe('');
    // 여러 `.`이 있으면 마지막 `.` 뒤만 본다.
    expect(extensionOf('a.tar.gz')).toBe('gz');
  });
});

describe('checkFile (FR-ATT-03·FR-ATT-04의 화면 사전 검사)', () => {
  it('FR-ATT-04 허용 목록의 확장자는 통과하고 목록 밖은 이유를 돌려준다', () => {
    expect(checkFile({ name: '보고서.pdf', size: 10 }, POLICY)).toBeNull();
    expect(checkFile({ name: ' Photo.PNG ', size: 10 }, POLICY)).toBeNull(); // 대소문자 무시
    expect(checkFile({ name: '정리.zip', size: 10 }, POLICY)).toBeNull();

    expect(checkFile({ name: 'run.exe', size: 10 }, POLICY)).toBe(extensionMessage(POLICY.extensions));
    expect(checkFile({ name: 'image.svg', size: 10 }, POLICY)).toBe(extensionMessage(POLICY.extensions));
    expect(checkFile({ name: 'noext', size: 10 }, POLICY)).toBe(extensionMessage(POLICY.extensions));
    expect(checkFile({ name: '.pdf', size: 10 }, POLICY)).toBe(extensionMessage(POLICY.extensions));
    // 이유 안에 허용 목록이 그대로 적혀 있다(서버 문구와 같은 자리).
    expect(checkFile({ name: 'run.exe', size: 10 }, POLICY)).toBe('허용하지 않는 파일 형식입니다(허용: pdf, txt, png, zip).');
  });

  it('FR-ATT-03 한도와 같은 크기는 통과하고 한도 + 1바이트는 이유를 돌려준다', () => {
    expect(checkFile({ name: 'a.pdf', size: MB }, POLICY)).toBeNull();
    expect(checkFile({ name: 'a.pdf', size: MB + 1 }, POLICY)).toBe(sizeLimitMessage(MB));
    expect(checkFile({ name: 'a.pdf', size: 11 * MB }, POLICY)).toBe('파일이 너무 큽니다(최대 1MB).');
  });

  it('FR-ATT-03 0바이트는 거부한다', () => {
    expect(checkFile({ name: '빈파일.txt', size: 0 }, POLICY)).toBe(EMPTY_FILE_MESSAGE);
    expect(EMPTY_FILE_MESSAGE).toBe('빈 파일은 올릴 수 없습니다.');
  });

  it('서버 검사 순서와 같이 크기를 확장자보다 먼저 본다', () => {
    // 한도를 넘이면서 확장자까지 목록 밖인 파일: 서버는 본문 파서에서 먼저 크기를 끊는다.
    expect(checkFile({ name: 'run.exe', size: MB + 1 }, POLICY)).toBe(sizeLimitMessage(MB));
  });
});

describe('checkCount (FR-ATT-03 글 하나의 첨부 수)', () => {
  it('한도와 같은 개수는 통과하고 하나를 더 넘기면 이유를 돌려준다', () => {
    expect(checkCount(3, POLICY.maxCount)).toBeNull();
    expect(checkCount(4, POLICY.maxCount)).toBe(countLimitMessage(POLICY.maxCount));
    expect(countLimitMessage(3)).toBe('첨부 파일은 글당 3개까지입니다.');
  });
});

describe('acceptAttribute (숨긴 파일 선택 칸의 `accept`)', () => {
  it('정책의 확장자 목록을 `.pdf,.txt,…`로 만든다(04-screens §4)', () => {
    expect(acceptAttribute(POLICY.extensions)).toBe('.pdf,.txt,.png,.zip');
    expect(acceptAttribute([])).toBe('');
  });
});
