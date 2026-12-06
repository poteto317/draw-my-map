import { jest } from "@jest/globals";
import { createDocumentBudget, type DocumentBudget } from "../src/documentBudget";

type Growth = { structs: number; bytes: number; nested: number };

function budget(options: { structs?: number; measured?: Array<{ bytes: number; nested: number }> } = {}) {
  let structs = options.structs ?? 0;
  const measured = [...(options.measured ?? [])];
  const measureDocument = jest.fn(() => measured.shift() ?? { bytes: 0, nested: 0 });
  const subject = createDocumentBudget({
    countStructs: () => structs,
    measureDocument,
    limits: { maxStructs: 100, maxBytes: 100, maxNested: 100 },
  });
  return { subject, measureDocument, setStructs: (value: number) => { structs = value; } };
}

const g = (structs: number, bytes: number, nested = 0): Growth => ({ structs, bytes, nested });

/** lowerBound と measure の結果が同じ（分割の無い update） */
function admitSame(subject: DocumentBudget, growth: Growth): boolean {
  return subject.admit(growth, () => growth);
}

describe("createDocumentBudget", () => {
  it("struct の数は上限ちょうどまで通し、1 つ超えると拒否する", () => {
    const { subject, setStructs } = budget({ structs: 99 });
    expect(admitSame(subject, g(1, 0))).toBe(true);
    setStructs(100);
    expect(admitSame(subject, g(1, 0))).toBe(false);
    expect(admitSame(subject, g(0, 0))).toBe(true);
  });

  it("今の struct の数が上限を超えていても、新しい struct が 0 の growth は byte 数だけで判定する", () => {
    // pending の予約で countStructs が上限を超えた後も、struct を増やさない step2 は通す
    const { subject } = budget({ structs: 150 });
    expect(admitSame(subject, g(0, 2))).toBe(true);
    expect(admitSame(subject, g(1, 2))).toBe(false);
    expect(admitSame(subject, g(0, 1_000))).toBe(false);
  });

  it("struct の数が上限を超えた後、lowerBound の struct が 0 でも measure で struct が出たら拒否する", () => {
    const { subject } = budget({ structs: 150 });
    expect(subject.admit(g(0, 2), () => g(0, 2))).toBe(true);
    expect(subject.admit(g(0, 2), () => g(1, 2))).toBe(false);
  });

  it("byte 数の見積もりが上限内なら測り直さない", () => {
    const { subject, measureDocument } = budget();
    expect(admitSame(subject, g(0, 50))).toBe(true);
    expect(admitSame(subject, g(0, 50))).toBe(true);
    expect(measureDocument).not.toHaveBeenCalled();
  });

  it("見積もりが上限を超えるときだけ測り直し、測った値で通す・拒否する", () => {
    const { subject, measureDocument } = budget({
      measured: [{ bytes: 60, nested: 0 }, { bytes: 61, nested: 0 }],
    });
    expect(admitSame(subject, g(0, 100))).toBe(true);
    // 見積もり 0 + 100 + 1 > 100 → 測り直し（60）→ 60 + 1 ≤ 100 で通す
    expect(admitSame(subject, g(0, 1))).toBe(true);
    expect(measureDocument).toHaveBeenCalledTimes(1);
    // 通した 1 が次の見積もりに足される: 60 + 1 + 40 > 100 → 測り直し（61）→ 61 + 40 > 100 で拒否
    expect(admitSame(subject, g(0, 40))).toBe(false);
    expect(measureDocument).toHaveBeenCalledTimes(2);
  });

  it("測り直した後は、ちょうど上限まで通す", () => {
    const { subject, measureDocument } = budget({ measured: [{ bytes: 60, nested: 0 }] });
    expect(admitSame(subject, g(0, 100))).toBe(true);
    // 見積もり 100 + 40 > 100 → 測り直し（60）→ 60 + 40 = 100 で通す
    expect(admitSame(subject, g(0, 40))).toBe(true);
    expect(measureDocument).toHaveBeenCalledTimes(1);
  });

  it("拒否した分は見積もりに足さない", () => {
    const { subject, measureDocument } = budget({ measured: [{ bytes: 90, nested: 0 }] });
    expect(admitSame(subject, g(0, 101))).toBe(false);
    expect(measureDocument).toHaveBeenCalledTimes(1);
    // 測った 90 + 10 ≤ 100 なので測り直さずに通す
    expect(admitSame(subject, g(0, 10))).toBe(true);
    expect(measureDocument).toHaveBeenCalledTimes(1);
  });

  it("struct の数で拒否したときは byte 数を測らない", () => {
    const { subject, measureDocument } = budget({ structs: 100 });
    expect(admitSame(subject, g(1, 1_000))).toBe(false);
    expect(measureDocument).not.toHaveBeenCalled();
  });

  describe("lowerBound で拒否したら measure を呼ばない", () => {
    it("struct の数", () => {
      const measure = jest.fn(() => g(0, 0));
      const { subject } = budget({ structs: 100 });
      expect(subject.admit(g(1, 0), measure)).toBe(false);
      expect(measure).not.toHaveBeenCalled();
    });

    it("byte 数", () => {
      const measure = jest.fn(() => g(0, 0));
      const { subject } = budget({ measured: [{ bytes: 90, nested: 0 }] });
      expect(admitSame(subject, g(0, 95))).toBe(true);
      // 95 + 11 > 100 → 測り直し（90）→ 90 + 11 > 100
      expect(subject.admit(g(0, 11), measure)).toBe(false);
      expect(measure).not.toHaveBeenCalled();
    });

    it("入れ子の値の数", () => {
      const measure = jest.fn(() => g(0, 0));
      const { subject } = budget({ measured: [{ bytes: 0, nested: 95 }] });
      expect(admitSame(subject, g(0, 0, 95))).toBe(true);
      // 95 + 6 > 100 → 測り直し（95）→ 95 + 6 > 100
      expect(subject.admit(g(0, 0, 6), measure)).toBe(false);
      expect(measure).not.toHaveBeenCalled();
    });
  });

  describe("lowerBound が通ると measure を 1 回呼び、その結果で判定する", () => {
    it("measure の結果が上限を超えれば拒否する", () => {
      const { subject } = budget();
      const measure = jest.fn(() => g(0, 101));
      expect(subject.admit(g(0, 10), measure)).toBe(false);
      expect(measure).toHaveBeenCalledTimes(1);
    });

    it("measure の結果を見積もりに足す", () => {
      const { subject, measureDocument } = budget();
      const measure = jest.fn(() => g(0, 30, 40));
      expect(subject.admit(g(0, 10), measure)).toBe(true);
      expect(measure).toHaveBeenCalledTimes(1);
      // 30 + 70 ≤ 100、40 + 60 ≤ 100 で測り直さない
      expect(admitSame(subject, g(0, 70, 60))).toBe(true);
      expect(measureDocument).not.toHaveBeenCalled();
      // 100 + 1 > 100 で測り直す
      expect(admitSame(subject, g(0, 1))).toBe(true);
      expect(measureDocument).toHaveBeenCalledTimes(1);
    });
  });

  describe("入れ子の値の見積もり", () => {
    it("見積もりが上限内なら測り直さない", () => {
      const { subject, measureDocument } = budget();
      expect(admitSame(subject, g(0, 0, 50))).toBe(true);
      expect(admitSame(subject, g(0, 0, 50))).toBe(true);
      expect(measureDocument).not.toHaveBeenCalled();
    });

    it("見積もりが上限を超えると測り直し、ちょうど上限まで通す", () => {
      const { subject, measureDocument } = budget({ measured: [{ bytes: 0, nested: 60 }] });
      expect(admitSame(subject, g(0, 0, 100))).toBe(true);
      // 100 + 40 > 100 → 測り直し（60）→ 60 + 40 = 100
      expect(admitSame(subject, g(0, 0, 40))).toBe(true);
      expect(measureDocument).toHaveBeenCalledTimes(1);
    });

    it("測り直しても上限を超えれば拒否する", () => {
      const { subject, measureDocument } = budget({ measured: [{ bytes: 0, nested: 61 }] });
      expect(admitSame(subject, g(0, 0, 100))).toBe(true);
      expect(admitSame(subject, g(0, 0, 40))).toBe(false);
      expect(measureDocument).toHaveBeenCalledTimes(1);
    });
  });

  it("1 回の admit で measureDocument は多くても 1 回", () => {
    const { subject, measureDocument } = budget({
      measured: [{ bytes: 50, nested: 0 }, { bytes: 0, nested: 0 }],
    });
    expect(admitSame(subject, g(0, 100))).toBe(true);
    // lowerBound で測り直し（50 + 10 ≤ 100）、measure の 60 は 50 + 60 > 100 で、もう測り直さずに拒否
    expect(subject.admit(g(0, 10), () => g(0, 60))).toBe(false);
    expect(measureDocument).toHaveBeenCalledTimes(1);
    // 50 + 10・50 + 40 ≤ 100 で測り直さずに通す
    expect(subject.admit(g(0, 10), () => g(0, 40))).toBe(true);
    expect(measureDocument).toHaveBeenCalledTimes(1);
  });

  it("lowerBound は見積もりで通り、measure の結果の判定で測り直して通す（byte 数）", () => {
    const { subject, measureDocument } = budget({ measured: [{ bytes: 0, nested: 0 }] });
    expect(admitSame(subject, g(0, 90))).toBe(true);
    // lowerBound は 90 + 5 ≤ 100 で測り直さない。measure の 90 + 20 > 100 で測り直し（0）→ 0 + 20 ≤ 100
    expect(subject.admit(g(0, 5), () => g(0, 20))).toBe(true);
    expect(measureDocument).toHaveBeenCalledTimes(1);
  });

  it("lowerBound は見積もりで通り、measure の結果の判定で測り直して通す（入れ子の値の数）", () => {
    const { subject, measureDocument } = budget({ measured: [{ bytes: 0, nested: 0 }] });
    expect(admitSame(subject, g(0, 0, 90))).toBe(true);
    expect(subject.admit(g(0, 0, 5), () => g(0, 0, 20))).toBe(true);
    expect(measureDocument).toHaveBeenCalledTimes(1);
  });

  it("measure が例外を投げたら投げ、見積もりは変わらない", () => {
    const { subject, measureDocument } = budget();
    expect(admitSame(subject, g(0, 90))).toBe(true);
    expect(() =>
      subject.admit(g(0, 1), () => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    // 90 + 10 ≤ 100 で測り直さずに通す
    expect(admitSame(subject, g(0, 10))).toBe(true);
    expect(measureDocument).not.toHaveBeenCalled();
  });
});
