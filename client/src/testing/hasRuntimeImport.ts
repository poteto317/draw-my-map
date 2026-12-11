/**
 * 値の静的 import と値の再エクスポートがあるか。
 * `import type` / `export type` / `type` だけの名前は数えない。
 * 動的 `import()` は見ない。判定は各 `from` の文だけを見る。
 */
export function hasRuntimeImport(source: string, specifier: string): boolean {
  const escaped = specifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const fromRe = new RegExp(`from\\s+["']${escaped}["']`, "g");
  for (const match of source.matchAll(fromRe)) {
    const statement = statementBeforeFrom(source, match.index ?? 0);
    const reexport = valueReexport(statement);
    if (reexport === true) return true;
    if (reexport === false) continue;
    if (valueImport(statement)) return true;
  }
  return false;
}

function statementBeforeFrom(source: string, fromIndex: number): string {
  const previous = source.lastIndexOf(";", fromIndex);
  return source.slice(previous < 0 ? 0 : previous + 1, fromIndex).trim();
}

function namedBindings(statement: string): { head: string; names: readonly string[] } | null {
  const brace = statement.match(/\{([\s\S]*)\}/);
  if (!brace) return null;
  const head = statement.slice(0, brace.index).replace(/,/g, "").trim();
  const names = brace[1]
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return { head, names };
}

/** 値の `export ... from` / `export * from` なら true。`export type` だけなら false。export でなければ null。 */
function valueReexport(statement: string): boolean | null {
  if (!/^export\b/.test(statement)) return null;
  if (/^export\s+type\b/.test(statement)) return false;
  if (/^export\s*\*/.test(statement)) return true;
  const named = namedBindings(statement);
  if (!named) return true;
  const head = named.head.replace(/^export\s*/, "").trim();
  if (head.length > 0) return true;
  return named.names.some((name) => !name.startsWith("type "));
}

function valueImport(statement: string): boolean {
  if (!/^import\b/.test(statement)) return false;
  if (/^import\s+type\b/.test(statement)) return false;
  const named = namedBindings(statement);
  // `import Foo, { type Bar }` の Foo は値。中括弧だけ見ると type-only に見える。
  const head = (named ? named.head : statement).replace(/^import\s*/, "").trim();
  if (head.length > 0) return true;
  if (!named) return true;
  return named.names.some((name) => !name.startsWith("type "));
}
