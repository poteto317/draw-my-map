import { useCallback, useRef } from "react";

/**
 * 注入された値があればそれを、無ければ既定の値を最初に使うときに作って使い回す関数を返す。
 * 描画中には作らない（idle のまま描画する編集シェルのテスト環境の fetch 欠落を避ける。useMapEditorShare と同じ）。
 * `create` にはモジュールの関数をそのまま渡す。描画中に作った関数を渡すと、戻り値の参照が毎回変わり、使う側の effect が動き直す。
 */
export function useLazyClient<T>(injected: T | undefined, create: () => T): () => T {
  const defaultClientRef = useRef<T | null>(null);
  return useCallback((): T => {
    if (injected !== undefined) return injected;
    if (defaultClientRef.current === null) {
      defaultClientRef.current = create();
    }
    return defaultClientRef.current;
  }, [injected, create]);
}
