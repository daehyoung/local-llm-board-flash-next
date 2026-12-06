import { http } from './client';
import type { User } from './types';

/** 03-api §3의 인증 엔드포인트. 엔드포인트마다 함수 하나(04-screens §1). */

export type SignupInput = { email: string; password: string; displayName: string };
export type LoginInput = { email: string; password: string };

/** 201 User + 쿠키. 400·409는 ApiError로 거절된다. */
export async function signup(input: SignupInput): Promise<User> {
  const { data } = await http.post<User>('/auth/signup', input);
  return data;
}

/** 200 User + 쿠키. 401·403·429는 ApiError로 거절된다. */
export async function login(input: LoginInput): Promise<User> {
  const { data } = await http.post<User>('/auth/login', input);
  return data;
}

/** 204. 세션·쿠키를 지운다. */
export async function logout(): Promise<void> {
  await http.post('/auth/logout');
}

/** 200 User. 로그인되어 있지 않으면 401(ApiError)이 나간다. */
export async function me(): Promise<User> {
  const { data } = await http.get<User>('/auth/me');
  return data;
}
