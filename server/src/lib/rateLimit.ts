/**
 * 로그인 시도 제한(FR-AUTH-05, 03-api §3의 2026-10-25 정정).
 * 메모리 Map(`createApp`마다 새로 만든다). 키는 `ip + ':' + email(소문자)`.
 *
 * 키마다 **실패 시각 목록**과 **거부 종료 시각**을 둔다.
 * 실패를 기록할 때 그 시각에서 거슬러 15분 안의 실패가 5번이 되면, **그 시각부터 15분 동안**
 * 그 키의 로그인은 비밀번호가 맞더라도 429로 거부한다.
 * - 창은 판정 시점에서 거슬러 세는 rolling 창이다. 첫 실패에서 시작하는 고정 창이 아니다(고정 창은 창 경계에 걸친 5번을 놓친다).
 * - 거부 기간은 5번째 실패 시각 + 15분으로 저장해 둔다. 그 시각이 지나면 거부는 끝나고, 실패 기록이 보관 기간(30분)을 넘기면 키를 지운다.
 * - **로그인 성공으로도 실패 기록을 지우지 않는다.** 요구사항은 15분 안의 실패 횟수만 세므로,
 *   사이에 성공이 있어도 5번이 되면 거부된다. 그래서 성공 경로에서 부를 `reset` 같은 것이 없다.
 * - 거부된 시도(429)는 실패로 세지 않는다(`routes/auth.ts`가 자격 확인 전에 판정한다).
 * - 30분보다 오래된 실패 시각은 버린다(거부는 늦어도 마지막 실패 + 15분까지이므로 기록을 더 둘 필요가 없다).
 *
 * 키마다 **실패 기록**과 **직렬화 사슬**을 둔다. `withKey(key, fn)`는 같은 키의 로그인을 한 번에 하나씩 처리한다
 * (03-api §3의 2026-10-25 정정). 거부는 `isBlocked`로 판정한 뒤에도 같은 키의 실패가 기록돼야 끝나므로,
 * 판정·조회·대조·기록을 한 사슬 안에 넣지 않으면 동시에 온 시도들이 같은 판정을 통과해 5번을 넘긴다.
 */

export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const RATE_LIMIT_MAX_FAILURES = 5;

/** 키의 접속지 부분. `req.ip`만 쓴다(`X-Forwarded-For`는 요청 주체가 바꿀 수 있는 값이라 제한이 우회된다). */
export function rateLimitKey(ip: string, email: string): string {
  return `${ip}:${email.trim().toLowerCase()}`;
}

export type RateLimiter = {
  /** 지금 거부 기간(5번째 실패 시각 ~ 그로부터 15분) 안에 있는지 판정한다. */
  isBlocked(key: string): boolean;
  /** 자격이 맞지 않는 로그인 실패를 기록한다. 5번째가 되는 순간 거부가 시작된다. */
  recordFailure(key: string): void;
  /**
   * 같은 키의 작업(`fn`)을 서로 기다리게 한다. 다른 키는 기다리지 않는다.
   * `fn`이 던진 오류는 호출자에게 그대로 간다(사슬은 오류로 끊기지 않는다).
   */
  withKey<T>(key: string, fn: () => Promise<T>): Promise<T>;
};

export type RateLimiterOptions = {
  windowMs?: number;
  maxFailures?: number;
  /** 테스트가 시각을 고정할 수 있게 둔다(기본값은 시계). */
  now?: () => number;
};

type KeyState = {
  /** 가장 최근이 뒤에 있는 실패 시각 목록. */
  failures: number[];
  /** 이 시각까지 거부한다(거부 중이지 않으면 0). */
  blockedUntil: number;
};

/** 창 밖의 실패가 쌓이지만 않도록, 키가 많은 때 한 번 전체를 정리한다. */
const SWEEP_THRESHOLD = 1000;

/** 키마다 기다리는 순서. `tail`은 마지막에 들어온 작업이 끝나는 순간, `waiting`은 사슬에 남은 작업 수. */
type KeyChain = { tail: Promise<void>; waiting: number };

export function createRateLimiter(options: RateLimiterOptions = {}): RateLimiter {
  const windowMs = options.windowMs ?? RATE_LIMIT_WINDOW_MS;
  const maxFailures = options.maxFailures ?? RATE_LIMIT_MAX_FAILURES;
  // 실패 시각을 보관하는 길이. 거부는 늦어도 마지막 실패 + `windowMs`까지라 그 두 배면 충분하다(03-api §3).
  const retentionMs = windowMs * 2;
  const now = options.now ?? ((): number => Date.now());
  const keys = new Map<string, KeyState>();
  const chains = new Map<string, KeyChain>();

  /** 보관 기간(기본 30분)을 지난 시각과 지나간 거부를 정리한다. 아무것도 남지 않으면 키를 지운다. */
  function keep(key: string): KeyState | null {
    const stamp = now();
    const state = keys.get(key);
    if (state === undefined) return null;
    state.failures = state.failures.filter((at) => stamp - at < retentionMs);
    if (state.blockedUntil <= stamp) state.blockedUntil = 0;
    if (state.failures.length === 0 && state.blockedUntil === 0) {
      keys.delete(key);
      return null;
    }
    return state;
  }

  function sweep(): void {
    for (const key of [...keys.keys()]) keep(key);
  }

  return {
    isBlocked(key) {
      const state = keep(key);
      return state !== null && now() < state.blockedUntil;
    },
    recordFailure(key) {
      const stamp = now();
      const state: KeyState = keys.get(key) ?? { failures: [], blockedUntil: 0 };
      keys.set(key, state);
      state.failures.push(stamp);

      // 거슬러 세는 창: 지금 시각에서 15분 안의 실패 횟수(자기 자신 포함).
      const withinWindow = state.failures.filter((at) => stamp - at < windowMs).length;
      if (withinWindow >= maxFailures) {
        // 거부는 5번째 실패 시각부터 15분. 이미 더 길게 잡혀 있으면 늘리지 않는다.
        state.blockedUntil = Math.max(state.blockedUntil, stamp + windowMs);
      }
      if (keys.size > SWEEP_THRESHOLD) sweep();
    },
    async withKey(key, fn) {
      // 자기 차례를 사슬 끝에 건다. `tail`는 절대 거부하지 않으므로(`release`가 푼다) 앞 작업이 실패해도 사슬이 끊기지 않는다.
      const chain: KeyChain = chains.get(key) ?? { tail: Promise.resolve(), waiting: 0 };
      chains.set(key, chain);
      chain.waiting += 1;
      const previous = chain.tail;
      let release: () => void = () => {};
      chain.tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      try {
        await previous;
        return await fn();
      } finally {
        release();
        chain.waiting -= 1;
        // 사슬이 비면 키를 지운다(거부 기록과 달리 대기자가 없는 사슬은 계속 둘 필요가 없다).
        if (chain.waiting === 0 && chains.get(key) === chain) chains.delete(key);
      }
    },
  };
}
