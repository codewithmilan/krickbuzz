const WINDOW_MS = 10_000;
const MAX_MESSAGES = 5;

const userTimestamps = new Map<string, number[]>();

export function checkChatRateLimit(userId: string): { allowed: boolean; retryAfterMs: number } {
  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  const recent = (userTimestamps.get(userId) ?? []).filter((ts) => ts > cutoff);

  if (recent.length >= MAX_MESSAGES) {
    const oldest = recent[0];
    userTimestamps.set(userId, recent);
    return { allowed: false, retryAfterMs: Math.max(0, oldest + WINDOW_MS - now) };
  }

  recent.push(now);
  userTimestamps.set(userId, recent);
  return { allowed: true, retryAfterMs: 0 };
}

export function resetRateLimits(): void {
  userTimestamps.clear();
}
