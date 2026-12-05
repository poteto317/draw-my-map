import { jest } from "@jest/globals";
import { createDocumentBudget } from "../src/documentBudget";

function budget(options: { structs?: number; measured?: number[] } = {}) {
  let structs = options.structs ?? 0;
  const measured = [...(options.measured ?? [])];
  const encodedBytes = jest.fn(() => measured.shift() ?? 0);
  const subject = createDocumentBudget({
    countStructs: () => structs,
    encodedBytes,
    limits: { maxStructs: 100, maxBytes: 100 },
  });
  return { subject, encodedBytes, setStructs: (value: number) => { structs = value; } };
}

describe("createDocumentBudget", () => {
  it("struct の数は上限ちょうどまで通し、1 つ超えると拒否する", () => {
    const { subject, setStructs } = budget({ structs: 99 });
    expect(subject.admit({ structs: 1, bytes: 0 })).toBe(true);
    setStructs(100);
    expect(subject.admit({ structs: 1, bytes: 0 })).toBe(false);
    expect(subject.admit({ structs: 0, bytes: 0 })).toBe(true);
  });

  it("今の struct の数が上限を超えていても、新しい struct が 0 の growth は byte 数だけで判定する", () => {
    // pending の予約で countStructs が上限を超えた後も、struct を増やさない step2 は通す
    const { subject } = budget({ structs: 150 });
    expect(subject.admit({ structs: 0, bytes: 2 })).toBe(true);
    expect(subject.admit({ structs: 1, bytes: 2 })).toBe(false);
    expect(subject.admit({ structs: 0, bytes: 1_000 })).toBe(false);
  });

  it("byte 数の見積もりが上限内なら測り直さない", () => {
    const { subject, encodedBytes } = budget();
    expect(subject.admit({ structs: 0, bytes: 50 })).toBe(true);
    expect(subject.admit({ structs: 0, bytes: 50 })).toBe(true);
    expect(encodedBytes).not.toHaveBeenCalled();
  });

  it("見積もりが上限を超えるときだけ測り直し、測った値で通す・拒否する", () => {
    const { subject, encodedBytes } = budget({ measured: [60, 61] });
    expect(subject.admit({ structs: 0, bytes: 100 })).toBe(true);
    // 見積もり 0 + 100 + 1 > 100 → 測り直し（60）→ 60 + 1 ≤ 100 で通す
    expect(subject.admit({ structs: 0, bytes: 1 })).toBe(true);
    expect(encodedBytes).toHaveBeenCalledTimes(1);
    // 通した 1 が次の見積もりに足される: 60 + 1 + 40 > 100 → 測り直し（61）→ 61 + 40 > 100 で拒否
    expect(subject.admit({ structs: 0, bytes: 40 })).toBe(false);
    expect(encodedBytes).toHaveBeenCalledTimes(2);
  });

  it("測り直した後は、ちょうど上限まで通す", () => {
    const { subject, encodedBytes } = budget({ measured: [60] });
    expect(subject.admit({ structs: 0, bytes: 100 })).toBe(true);
    // 見積もり 100 + 40 > 100 → 測り直し（60）→ 60 + 40 = 100 で通す
    expect(subject.admit({ structs: 0, bytes: 40 })).toBe(true);
    expect(encodedBytes).toHaveBeenCalledTimes(1);
  });

  it("拒否した分は見積もりに足さない", () => {
    const { subject, encodedBytes } = budget({ measured: [90] });
    expect(subject.admit({ structs: 0, bytes: 101 })).toBe(false);
    expect(encodedBytes).toHaveBeenCalledTimes(1);
    // 測った 90 + 10 ≤ 100 なので測り直さずに通す
    expect(subject.admit({ structs: 0, bytes: 10 })).toBe(true);
    expect(encodedBytes).toHaveBeenCalledTimes(1);
  });

  it("struct の数で拒否したときは byte 数を測らない", () => {
    const { subject, encodedBytes } = budget({ structs: 100 });
    expect(subject.admit({ structs: 1, bytes: 1_000 })).toBe(false);
    expect(encodedBytes).not.toHaveBeenCalled();
  });
});
