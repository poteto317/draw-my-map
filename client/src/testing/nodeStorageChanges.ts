const root = {
  id: 1, parentId: null, x: 0, y: 0, width: 100, height: 40,
  label: "ルート", importance: "medium",
};
const child = { ...root, id: 2, parentId: 1 };
function body(...nodes: object[]) {
  return JSON.stringify({ version: 3, layoutMode: "manual", nodes });
}
const original = body(root, child);
const empty = body({ ...root, note: "", tags: [], customAttributes: [] }, child);

const allEmpty = body({
  ...root, illustration: "", note: "", icon: "", kind: "",
  links: [], tags: [], sources: [], mapLinks: [], customAttributes: [],
}, child);
const invalidImage = { ...root, illustration: "invalid" };

function formatted(json: string) {
  return `${JSON.stringify(JSON.parse(json), null, 2)}\n`;
}

export const nodeStorageChanges = [
  { oldValue: original, newValue: allEmpty, ignore: true },
  { oldValue: allEmpty, newValue: original, ignore: true },
  { oldValue: body(invalidImage, child), newValue: body({ ...invalidImage, note: "" }, child), ignore: false },
  { oldValue: original, newValue: formatted(original), ignore: false },
  { oldValue: formatted(original), newValue: formatted(original).trimEnd(), ignore: false },
  { oldValue: formatted(original), newValue: formatted(empty), ignore: true },
  { oldValue: original, newValue: empty, ignore: true },
  { oldValue: empty, newValue: original, ignore: true },
  ...[
    null, "{", body({ ...root, note: " " }, child),
    body({ ...root, tags: null }, child),
    body({ ...root, future: true }, child), body(child, root),
  ].map((newValue) => ({ oldValue: empty, newValue, ignore: false })),
];
