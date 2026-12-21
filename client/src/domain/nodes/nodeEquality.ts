import { resolveLabelBold, resolveLabelFontSize, resolveLabelUnderline } from "@/domain/nodes/labelTextStyle";
import { areNodeLinksEqual } from "@/domain/nodes/nodeLink";
import { areNodeMapLinksEqual } from "@/domain/nodes/nodeMapLink";
import { areNodeSourcesEqual } from "@/domain/nodes/nodeSource";
import { areNodeTagsEqual } from "@/domain/nodes/nodeTag";
import { areCustomAttributesEqual, areNodeTasksEqual } from "@/domain/nodes/nodeTaskAttributes";
import type { Node } from "@/types/node";

type Comparison = {
  equal: (a: Node, b: Node) => boolean;
  empty?: "string" | "array";
};

function same(key: keyof Node): Comparison {
  return { equal: (a, b) => a[key] === b[key] };
}

function optionalText(key: "illustration" | "note" | "icon" | "kind"): Comparison {
  return { empty: "string", equal: (a, b) => (a[key] ?? "") === (b[key] ?? "") };
}

const comparisons: Record<keyof Node, Comparison> = {
  id: same("id"),
  parentId: same("parentId"),
  x: same("x"),
  y: same("y"),
  width: same("width"),
  height: same("height"),
  label: same("label"),
  importance: same("importance"),
  illustration: optionalText("illustration"),
  note: optionalText("note"),
  links: { empty: "array", equal: (a, b) => areNodeLinksEqual(a.links, b.links) },
  tags: { empty: "array", equal: (a, b) => areNodeTagsEqual(a.tags, b.tags) },
  sources: { empty: "array", equal: (a, b) => areNodeSourcesEqual(a.sources, b.sources) },
  mapLinks: { empty: "array", equal: (a, b) => areNodeMapLinksEqual(a.mapLinks, b.mapLinks) },
  locked: same("locked"),
  layoutPinned: same("layoutPinned"),
  labelFontSize: { equal: (a, b) => resolveLabelFontSize(a) === resolveLabelFontSize(b) },
  labelBold: { equal: (a, b) => resolveLabelBold(a) === resolveLabelBold(b) },
  labelUnderline: { equal: (a, b) => resolveLabelUnderline(a) === resolveLabelUnderline(b) },
  icon: optionalText("icon"),
  kind: optionalText("kind"),
  task: { equal: (a, b) => areNodeTasksEqual(a.task, b.task) },
  customAttributes: {
    empty: "array",
    equal: (a, b) => areCustomAttributesEqual(a.customAttributes ?? [], b.customAttributes ?? []),
  },
};

export const NODE_EMPTY_FIELDS = Object.entries(comparisons).flatMap(([key, { empty }]) =>
  empty ? [{ key, empty }] : [],
);

const rules = Object.values(comparisons);

export function areNodesEqual(a: Node, b: Node): boolean {
  return a === b || rules.every(({ equal }) => equal(a, b));
}
