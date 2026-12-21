import assert from "node:assert/strict";
import test from "node:test";
import { ESLint } from "eslint";

const rule = "architecture/layer-imports";
const eslint = new ESLint({ ruleFilter: ({ ruleId }) => ruleId === rule });

async function check(path, code, allowed) {
  const [result] = await eslint.lintText(code, { filePath: "src/" + path });
  assert.deepEqual(result.messages.map(m => [m.ruleId, m.severity]),
    allowed ? [] : [[rule, 2]], path + " " + code);
}

test("§2.2 全層の通常依存", async () => {
  const layers = ["app", "components", "hooks", "services", "domain", "server", "config", "types"];
  const matrix = ["11100011", "01111011", "00111011", "00011011",
    "00001011", "00001111", "00000011", "00000001"];
  for (const [i, from] of layers.entries()) {
    for (const [j, to] of layers.entries()) {
      await check(from + "/sample.ts", `import "@/${to}/item"`, matrix[i][j] === "1");
    }
  }
});

test("例外のファイル・シンボル・型指定を限定する", async () => {
  for (const [path, target, name, type] of [
    ["types/mapImageExport.ts", "domain/imageExport/mapSvgDocument", "MapSvgDocument", true],
    ["types/nodeSearch.ts", "domain/search/nodeLabelSearch", "NodeSearchMatch", true],
    ["hooks/useMapLibraryDialogState.ts", "components/layout/MapLibraryNoticeRegion", "ShellNotice", true],
    ["app/page.tsx", "domain/mapLibrary/mapIndex", "MapIndexEntry", true],
    ["app/page.tsx", "domain/mapLibrary/mapLibraryMeta", "MapLibraryMetaV1", true],
    ["app/page.tsx", "domain/mapLibrary/mapTrash", "MapTrashEntry", true],
    ["app/page.tsx", "domain/mapLibrary/mapLibraryMeta", "createEmptyMapLibraryMeta", false],
    ["app/page.tsx", "services/persistence/mapIdGenerator", "generateMapId", false],
    ["app/page.tsx", "services/persistence/mapLibraryStorage", "getBrowserMapLibraryStorage", false],
  ]) {
    const code = `import { ${type ? "type " : ""}${name} } from "@/${target}"`;
    await check(path, code, true);
    await check(path, code.replace(name, name + ", other"), false);
    await check(path, code.replace(target, target + "Other"), false);
    await check(path.replace(/[^/]+$/, "other.ts"), code, false);
    if (type) await check(path, code.replace("type ", ""), false);
  }
  await check("app/api/x/route.ts", 'import "@/server/x"', true);
  await check("app/api/x/helper.ts", 'import "@/server/x"', false);
});

test("相対パス・再公開・動的参照・型・Map内のHooks", async () => {
  for (const code of [
    'export * from "../components/x"', 'export { x } from "@/components/x"',
    'import("../components/x")', 'require("@/components/x")',
    'type X = import("@/components/x").X', 'import type { X } from "@/components/x"',
    'import(`@/components/x`)', 'require(`../components/x`)',
    'import x = require("@/components/x")',
  ]) await check("domain/tested.ts", code, false);
  for (const path of ["components/map/useMapViewport.ts", "components/map/pixi/usePixiApplication.ts"]) {
    await check(path, 'import "@/components/x"', false);
    await check("hooks/x.ts", `import "@/${path.slice(0, -3)}"`, true);
  }
  await check("domain/testing/x.ts", 'import "@/components/x"', true);
  await check("domain/x.ts", 'import "@/domain/testing/helper"', false);
  await check("domain/x.test.ts", 'import "@/components/x"', true);
});

test("本体の実ファイルに適用し、違反・構文エラーがない", async () => {
  const results = await eslint.lintFiles(["src/**/*.{ts,tsx}"]);
  let count = 0;
  const errors = [];
  for (const result of results) {
    const config = await eslint.calculateConfigForFile(result.filePath);
    if (config?.rules[rule]?.[0] === 2) count++;
    for (const m of result.messages) {
      if (m.fatal || m.ruleId === rule) errors.push(`${result.filePath}:${m.line} ${m.message}`);
    }
  }
  assert.ok(count > 200);
  assert.equal(errors.length, 0, errors.join("\n"));
});

test("Map内のuse*.tsxはUIとして扱う", async () => {
  await check("components/map/useMenu.tsx", 'import "@/components/x"', true);
  await check("hooks/x.ts", 'import "@/components/map/useMenu.tsx"', false);
  await check("hooks/x.ts", 'import "@/components/map/useMenu"', false);
});
