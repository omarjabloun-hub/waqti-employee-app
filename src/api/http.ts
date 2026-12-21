/* fetch with a time limit. A request that hangs (dead Wi-Fi, a proxy that
   never answers) is aborted and fails like any network error, so nothing
   waits forever: screens fall back to their cached copy, the outbox retries. */

export const REQUEST_TIMEOUT_MS = 20_000;

export function withTimeout(f: typeof fetch, ms = REQUEST_TIMEOUT_MS): typeof fetch {
  return async (input, init) => {
    if (init?.signal) return f(input, init);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      // Raced as well: a fetch that ignores the abort signal must not hang either.
      return await Promise.race([
        f(input, { ...init, signal: ctl.signal }),
        new Promise<never>((_, reject) => ctl.signal.addEventListener("abort", () => reject(new TimeoutError()))),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
}

export class TimeoutError extends Error {
  constructor() {
    super("request timed out");
    this.name = "AbortError";
  }
}
