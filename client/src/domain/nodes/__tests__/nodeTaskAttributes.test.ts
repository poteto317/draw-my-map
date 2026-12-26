import {
  MAX_CUSTOM_OPTIONS,
  normalizeNodeTask,
  normalizeCustomAttributes,
  parseCustomNumber,
} from "../nodeTaskAttributes";

test("validates Gregorian dates and task shape", () => {
  expect(normalizeNodeTask({ completed: false, dueDate: "2000-02-29" }).ok).toBe(true);
  expect(normalizeNodeTask({ completed: true, dueDate: "1900-02-29" }).ok).toBe(false);
});
test.each(["", "1e-9999", "0x10", "Infinity", "1x"])("rejects numeric input %s", (value) => {
  expect(parseCustomNumber(value).ok).toBe(false);
});
test.each([["-0", 0], [".5", 0.5], ["1e2", 100], ["-1", -1]] as const)("accepts numeric input %s", (input, value) => {
  expect(parseCustomNumber(input)).toEqual({ ok: true, value });
});
test("rejects duplicate attribute names after normalization", () => {
  expect(normalizeCustomAttributes([
    { name: "Ａ", type: "number", value: 0 },
    { name: "a", type: "number", value: 1 },
  ]).ok).toBe(false);
});

test("全角・大文字だけが違う選択肢を拒否する", () => {
  expect(normalizeCustomAttributes([
    { name: "区分", type: "choice", value: "a", options: ["Ａ", "a"] },
  ])).toEqual({ ok: false, reason: "duplicate" });
});

test("担当者の生入力と正規化後のUTF-16上限を適用する", () => {
  expect(normalizeNodeTask({ completed: false, assignee: " ".repeat(255) + "A" })).toEqual({
    ok: true, value: { completed: false, assignee: "A" },
  });
  expect(normalizeNodeTask({ completed: false, assignee: " ".repeat(256) + "A" }).ok).toBe(false);
  expect(normalizeNodeTask({ completed: false, assignee: "😀".repeat(15) }).ok).toBe(true);
  expect(normalizeNodeTask({ completed: false, assignee: "😀".repeat(16) }).ok).toBe(false);
});

test("非有限な保存値と11件の属性を拒否する", () => {
  expect(normalizeCustomAttributes([{ name: "件数", type: "number", value: NaN }]).ok).toBe(false);
  expect(normalizeCustomAttributes(Array.from({ length: 11 }, (_, index) => ({
    name: `件数${index}`, type: "number", value: index,
  })))).toEqual({ ok: false, reason: "too-many" });
});

test("選択肢型で11件の候補を拒否する", () => {
  const options = Array.from({ length: MAX_CUSTOM_OPTIONS + 1 }, (_, index) => `候補${index}`);
  expect(normalizeCustomAttributes([
    { name: "区分", type: "choice", options, value: "候補0" },
  ])).toEqual({ ok: false, reason: "too-many-options" });
});

test.each([null, [], "x", 1])("オブジェクトでないタスクと属性 %j を拒否する", (raw) => {
  expect(normalizeNodeTask(raw)).toEqual({ ok: false, reason: "invalid" });
  expect(normalizeCustomAttributes([raw])).toEqual({ ok: false, reason: "invalid" });
});

test("タスクは決まった項目だけを受け付け、余分な項目があれば拒否する", () => {
  const task = { completed: false, dueDate: "2026-12-25", assignee: "山田" };
  expect(normalizeNodeTask(task)).toEqual({ ok: true, value: task });
  expect(normalizeNodeTask({ ...task, extra: "x" })).toEqual({ ok: false, reason: "invalid" });
});

test.each([
  [{ name: "件数", type: "number", value: 1 }],
  [{ name: "期限", type: "date", value: "2026-12-25" }],
  [{ name: "区分", type: "choice", value: "甲", options: ["甲", "乙"] }],
])("属性 %j は決まった項目だけを受け付け、余分な項目があれば拒否する", (attribute) => {
  expect(normalizeCustomAttributes([attribute])).toEqual({ ok: true, value: [attribute] });
  expect(normalizeCustomAttributes([{ ...attribute, extra: "x" }])).toEqual({ ok: false, reason: "invalid" });
});

test.each([
  [{ name: "件数", type: "number", value: 1, options: ["甲"] }],
  [{ name: "期限", type: "date", value: "2026-12-25", options: ["甲"] }],
])("候補を持てるのは選択肢型だけ（%j）", (attribute) => {
  expect(normalizeCustomAttributes([attribute])).toEqual({ ok: false, reason: "invalid" });
});
