export type ExternalStore<T> = {
  getSnapshot: () => T;
  subscribe: (listener: () => void) => () => void;
  publish: (next: T) => void;
  // 空の値に戻す。
  clear: () => void;
};

// 値を React の state 外で保持するストア。isSame が同じと判定した値では、参照を変えず通知もしない。
export function createExternalStore<T>(
  empty: T,
  isSame: (a: T, b: T) => boolean,
): ExternalStore<T> {
  let current = empty;
  const listeners = new Set<() => void>();

  const publish = (next: T) => {
    if (isSame(current, next)) return;
    current = next;
    // 開始時点の写しに対して通知し、通知中の登録・解除をその回に反映しない。
    for (const listener of Array.from(listeners)) {
      try {
        listener();
      } catch (error) {
        // リスナーの例外で残りの通知を止めない。
        console.error(error);
      }
    }
  };

  return {
    getSnapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish,
    clear: () => publish(empty),
  };
}
