let pixiImportPromise: Promise<typeof import("pixi.js")> | null = null;

// キャンバス init より前に始めた import を、init が同じ Promise で待つ。
// 失敗した Promise は捨てる。成功したときだけ共有する。
export function preloadPixi(): Promise<typeof import("pixi.js")> {
  if (!pixiImportPromise) {
    const pending = import("pixi.js").then(
      (pixi) => pixi,
      (error: unknown) => {
        if (pixiImportPromise === pending) pixiImportPromise = null;
        throw error;
      },
    );
    pixiImportPromise = pending;
  }
  return pixiImportPromise;
}
