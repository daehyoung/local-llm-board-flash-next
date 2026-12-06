/** 03-api.md §1·§2의 응답 타입. 서버 JSON은 camelCase다(00-overview §4). */

export type Role = 'user' | 'admin';
export type UserStatus = 'active' | 'disabled';

export type User = {
  id: number;
  email: string;
  displayName: string;
  role: Role;
  status: UserStatus;
  createdAt: string;
};

export type Category = {
  id: number;
  parentId: number | null;
  name: string;
  sortOrder: number;
  writeRole: Role;
  children: Category[];
};

export type PostSummary = {
  id: number;
  title: string;
  excerpt: string;
  category: { id: number; name: string };
  author: { id: number; displayName: string };
  createdAt: string;
  updatedAt: string;
};

export type PostPermissions = {
  canEdit: boolean;
  canDelete: boolean;
  canRecategorize: boolean;
};

export type PostDetail = Omit<PostSummary, 'excerpt'> & {
  bodyMd: string;
  permissions: PostPermissions;
  /** 03-api §9 6번: 상세 응답만 담는다(목록·검색에는 없다). `id` 순서다. */
  attachments: Attachment[];
};

/** 03-api §2의 `Attachment`(03-api §9). 첨부를 바꿔도 글의 `updatedAt`은 바뀌지 않는다(FR-ATT-01). */
export type Attachment = {
  id: number;
  filename: string;
  sizeBytes: number;
  createdAt: string;
};

/** 03-api §9 7번의 `AttachmentPolicy`. 화면은 이 값으로 미리 검사하고 안내 문구를 만든다(FR-ATT-03·04). */
export type AttachmentPolicy = {
  maxBytes: number;
  maxCount: number;
  extensions: string[];
};

/** 03-api §1의 페이지 응답. page는 1부터, size는 1~50(기본 20). */
export type Page<T> = {
  items: T[];
  page: number;
  size: number;
  total: number;
};

/** 03-api §1의 오류 응답 본문. */
export type ApiErrorDetail = { path: string; message: string };
export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
  };
};
