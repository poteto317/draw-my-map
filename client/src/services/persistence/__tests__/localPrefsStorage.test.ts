import { resolveLocalPrefsStorage } from "@/services/persistence/localPrefsStorage";

describe("resolveLocalPrefsStorage", () => {
  it("localStorage が使えるときはそれを返す", () => {
    expect(resolveLocalPrefsStorage()).toBe(window.localStorage);
  });

  it("localStorage が使えないときは、書いた値を保つ同じ代替を返す", () => {
    const getter = jest
      .spyOn(window, "localStorage", "get")
      .mockImplementation(() => {
        throw new DOMException("blocked", "SecurityError");
      });

    try {
      const storage = resolveLocalPrefsStorage();
      expect(storage.length).toBe(0);

      storage.setItem("a", "1");
      storage.setItem("b", "2");

      const again = resolveLocalPrefsStorage();
      expect(again).toBe(storage);
      expect(again.getItem("a")).toBe("1");
      expect(again.length).toBe(2);
      expect(again.key(0)).toBe("a");
      expect(again.key(2)).toBeNull();

      again.removeItem("a");
      expect(again.getItem("a")).toBeNull();
      expect(again.length).toBe(1);
    } finally {
      // 代替はモジュールに残るので、getter を戻す前に消す
      const storage = resolveLocalPrefsStorage();
      storage.removeItem("a");
      storage.removeItem("b");
      getter.mockRestore();
    }
  });
});
