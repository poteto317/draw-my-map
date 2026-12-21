import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../src/", import.meta.url));

// docs/architecture/overview.md §2.2。同行は常に許可。
const allowed = new Map([
  ["app", ["components", "hooks", "config", "types"]],
  ["components", ["hooks", "services", "domain", "config", "types"]],
  ["hooks", ["services", "domain", "config", "types"]],
  ["services", ["domain", "config", "types"]],
  ["server", ["domain", "config", "types"]],
  ["domain", ["config", "types"]],
  ["config", ["types"]],
  ["types", []],
]);

function layer(file) {
  if (/^components\/map\/(use[^/]*|pixi\/usePixiApplication)\.ts$/.test(file)) return "hooks";
  return file.split("/")[0];
}

// use*.tsx は UI。拡張子省略と .js 指定は実在する .ts だけを Hooks にする。
function targetLayer(specifier, target) {
  if (specifier !== target && specifier !== target + ".js") return layer(specifier);
  const candidate = target + ".ts";
  if (layer(target) === "components" && layer(candidate) === "hooks"
    && existsSync(path.join(root, candidate))) return "hooks";
  return layer(specifier);
}

// 例外は参照元、参照先、名前付き import の組で限定する。
const exceptions = new Map([
  ["types/mapImageExport.ts", new Map([
    ["domain/imageExport/mapSvgDocument", ["type MapSvgDocument"]],
  ])],
  ["types/nodeSearch.ts", new Map([
    ["domain/search/nodeLabelSearch", ["type NodeSearchMatch"]],
  ])],
  ["hooks/useMapLibraryDialogState.ts", new Map([
    ["components/layout/MapLibraryNoticeRegion", ["type ShellNotice"]],
  ])],
  ["app/page.tsx", new Map([
    ["domain/mapLibrary/mapIndex", ["type MapIndexEntry"]],
    ["domain/mapLibrary/mapLibraryMeta", ["type MapLibraryMetaV1", "createEmptyMapLibraryMeta"]],
    ["domain/mapLibrary/mapTrash", ["type MapTrashEntry"]],
    ["services/persistence/mapIdGenerator", ["generateMapId"]],
    ["services/persistence/mapLibraryStorage", ["getBrowserMapLibraryStorage"]],
  ])],
]);

function isException(file, target, node) {
  if (layer(target) === "server" && /^app\/(.*\/)?route\.[jt]s$/.test(file)) return true;
  const names = exceptions.get(file)?.get(target);
  if (!names || node.type !== "ImportDeclaration" || !node.specifiers.length) return false;
  return node.specifiers.every(spec => {
    if (spec.type !== "ImportSpecifier") return false;
    const type = node.importKind === "type" || spec.importKind === "type";
    return names.includes((type ? "type " : "") + (spec.imported.name ?? spec.imported.value));
  });
}

function relative(file) {
  return path.relative(root, file).split(path.sep).join("/");
}

const layerImports = {
  meta: { type: "problem", schema: [] },
  create(context) {
    const file = relative(context.filename);
    const from = layer(file);
    if (!allowed.has(from)) return {};

    function check(node, source = node.source) {
      const value = source?.type === "TemplateLiteral" && source.expressions.length === 0
        ? source.quasis[0].value.cooked
        : source?.value;
      if (typeof value !== "string") return;
      let resolved;
      if (value.startsWith("@/")) resolved = path.join(root, value.slice(2));
      else if (value.startsWith(".")) resolved = path.resolve(path.dirname(context.filename), value);
      else return;

      const specifier = relative(resolved);
      const target = specifier.replace(/\.[cm]?[jt]sx?$/, "");
      const to = targetLayer(specifier, target);
      const testOnly = /(^|\/)(testing|__tests__)\/|\.(test|spec)$/.test(target);
      if (!testOnly && (to === from || allowed.get(from).includes(to) || isException(file, target, node))) return;
      if (!testOnly && !allowed.has(to)) return;
      context.report({
        node: source,
        message: `${from} → ${to} の参照は禁止です（${value}）。docs/architecture/overview.md §2.2 を確認してください。`,
      });
    }

    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
      TSImportType: node => check(node, node.source ?? node.argument),
      TSExternalModuleReference: node => check(node, node.expression),
      "CallExpression[callee.name='require']": node => check(node, node.arguments[0]),
    };
  },
};

export default layerImports;
