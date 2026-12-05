import { readFileSync } from "node:fs";
import path from "node:path";

/** collab-worker の定数の正本（実ファイル）。値の写しは作らない（L-1310） */
const WORKER_CONSTANTS_PATH = path.resolve(
  __dirname,
  "../../../collab-worker/src/constants.ts",
);

/**
 * テスト専用: `collab-worker/src/constants.ts` の `export const NAME = <式>;` を読み、式を評価して返す。
 * 式はリテラル・算術・`as const` のみを想定する。見つからなければ例外。
 */
export function readCollabWorkerConstant(name: string): unknown {
  const source = readFileSync(WORKER_CONSTANTS_PATH, "utf8");
  const match = source.match(new RegExp(`export const ${name}\\s*=\\s*([^;]+);`));
  if (!match?.[1]) {
    throw new Error(`collab-worker constants に ${name} が無い: ${WORKER_CONSTANTS_PATH}`);
  }
  const expression = match[1].replace(/\s+as\s+const\s*$/, "").trim();
  return new Function(`"use strict"; return (${expression});`)();
}
