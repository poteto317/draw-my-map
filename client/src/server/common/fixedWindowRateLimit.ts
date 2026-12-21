export type FixedWindowRateLimiter = {
  /** true = 許可、false = 超過 */
  take(key: string): boolean;
  /** 期限切れ掃除後のバケット数（診断・テスト用） */
  size(): number;
};

export type FixedWindowRateLimitOptions = {
  /** 窓あたりの最大回数 */
  limit: number;
  /** 窓の長さ（ms） */
  windowMs: number;
  maxBuckets?: number;
  now?: () => number;
};

/** プロセス内固定窓。本番は単一インスタンス想定の最低限制御 */
export function createFixedWindowRateLimiter(options: FixedWindowRateLimitOptions): FixedWindowRateLimiter {
  type Bucket = { key: string; count: number; resetAt: number };
  const buckets = new Map<string, Bucket>();
  const maxBuckets = options.maxBuckets ?? 10_000;
  const now = options.now ?? Date.now;
  // 時計が逆行しても最短の期限を先頭に保つ最小ヒープ。固定窓なので期限の更新はない。
  const deadlines: Bucket[] = [];

  function insert(bucket: Bucket): void {
    buckets.set(bucket.key, bucket);
    let i = deadlines.length;
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (deadlines[parent].resetAt <= bucket.resetAt) break;
      deadlines[i] = deadlines[parent];
      i = parent;
    }
    deadlines[i] = bucket;
  }

  function gcExpired(t: number): void {
    while (deadlines.length && deadlines[0].resetAt <= t) {
      buckets.delete(deadlines[0].key);
      const last = deadlines.pop();
      if (!last || !deadlines.length) break;
      let i = 0;
      while (2 * i + 1 < deadlines.length) {
        let child = 2 * i + 1;
        if (child + 1 < deadlines.length &&
            deadlines[child + 1].resetAt < deadlines[child].resetAt) child++;
        if (last.resetAt <= deadlines[child].resetAt) break;
        deadlines[i] = deadlines[child];
        i = child;
      }
      deadlines[i] = last;
    }
  }

  return {
    take(key) {
      const t = now();
      // allow / deny とも期限切れを掃除（ユニークキー増加でのメモリ枯渇を防ぐ）
      gcExpired(t);
      const current = buckets.get(key);
      if (!current) {
        if (buckets.size >= maxBuckets) return false;
        insert({ key, count: 1, resetAt: t + options.windowMs });
        return true;
      }
      if (current.count >= options.limit) return false;
      current.count += 1;
      return true;
    },
    size() {
      gcExpired(now());
      return buckets.size;
    },
  };
}
