/**
 * Simple in-memory sliding-window rate limiter.
 *
 * Tracks request timestamps per identifier (typically an IP address).
 * If more than `limit` requests arrive within the last 60 seconds the
 * request is rejected.
 */
export class RateLimiter {
  private readonly requests = new Map<string, number[]>();
  private readonly windowMs = 60_000; // 1 minute

  constructor(private readonly limit: number) {}

  /**
   * Returns true if the identifier is within the rate limit, false otherwise.
   * Automatically records the current timestamp on allowed requests.
   */
  isAllowed(identifier: string): boolean {
    const now = Date.now();
    const timestamps = this.requests.get(identifier) ?? [];
    const recent = timestamps.filter((t) => now - t < this.windowMs);

    if (recent.length >= this.limit) {
      return false;
    }

    recent.push(now);
    this.requests.set(identifier, recent);
    return true;
  }

  /**
   * Starts a periodic cleanup interval that removes stale entries to
   * prevent unbounded memory growth.  Returns the timer handle so the
   * caller can clear it on shutdown.
   */
  startCleanup(intervalMs = 120_000): ReturnType<typeof setInterval> {
    return setInterval(() => {
      const now = Date.now();
      for (const [key, timestamps] of this.requests.entries()) {
        const recent = timestamps.filter((t) => now - t < this.windowMs);
        if (recent.length === 0) {
          this.requests.delete(key);
        } else {
          this.requests.set(key, recent);
        }
      }
    }, intervalMs);
  }
}
