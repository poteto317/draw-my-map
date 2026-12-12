import { fillMissingCollabNodeFields } from "@/domain/collab/fillMissingCollabNodeFields";

const complete = {
  id: 1,
  parentId: 2,
  x: 10,
  y: 20,
  width: 160,
  height: 64,
  label: "a",
  importance: "high",
};

describe("fillMissingCollabNodeFields", () => {
  it("欠けが無ければ渡したオブジェクトをそのまま返す", () => {
    expect(fillMissingCollabNodeFields(complete)).toBe(complete);
  });

  it("欠けた必須キーを固定の既定値で補い、入力は変えない", () => {
    const raw = { id: 1 };

    expect(fillMissingCollabNodeFields(raw)).toEqual({
      id: 1,
      parentId: null,
      x: 0,
      y: 0,
      width: 100,
      height: 60,
      label: "",
      importance: "medium",
    });
    expect(raw).toEqual({ id: 1 });
  });

  it("あるキーは値が不正でも上書きしない", () => {
    // y を欠けさせて早期 return を通らない経路にする
    const raw: Record<string, unknown> = { ...complete, x: Number.NaN, label: 1, parentId: null };
    delete raw.y;

    expect(fillMissingCollabNodeFields(raw)).toEqual({ ...raw, y: 0 });
  });

  it("id と任意キーは補わない", () => {
    const filled = fillMissingCollabNodeFields({});

    expect("id" in filled).toBe(false);
    expect("note" in filled).toBe(false);
  });
});
