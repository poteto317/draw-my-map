let pixiImportPromise: Promise<typeof import("pixi.js")> | null = null;

// キャンバス init より前に始めた import を、init が同じ Promise で待つ。
// pixi.js/unsafe-eval は、eval を使う処理をポリフィルに置き換える（CSP で 'unsafe-eval' を許さないため）。
// 失敗した Promise は捨てる。成功したときだけ共有する。
export function preloadPixi(): Promise<typeof import("pixi.js")> {
  if (!pixiImportPromise) {
    const pending = Promise.all([import("pixi.js"), import("pixi.js/unsafe-eval")]).then(
      ([pixi]) => pixi,
      (error: unknown) => {
        if (pixiImportPromise === pending) pixiImportPromise = null;
        throw error;
      },
    );
    pixiImportPromise = pending;
  }
  return pixiImportPromise;
}
