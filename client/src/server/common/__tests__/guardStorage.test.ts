/** @jest-environment node */

import type { ShareResult } from "@/domain/share/shareResult";
import { guardStorage } from "@/server/common/guardStorage";

const SECRET_MESSAGE = "d1-secret-detail";

describe("guardStorage", () => {
  it("成功の結果をそのまま返す", async () => {
    const result: ShareResult<string> = { ok: true, value: "value" };

    expect(await guardStorage(async () => result)).toBe(result);
  });

  it("失敗の結果をそのまま返す", async () => {
    const result: ShareResult<string> = { ok: false, reason: "not-found" };

    expect(await guardStorage(async () => result)).toBe(result);
  });

  it("reject を storage-error に変え、元のメッセージを含めない", async () => {
    const result = await guardStorage(() =>
      Promise.reject(new Error(SECRET_MESSAGE)),
    );

    expect(result).toStrictEqual({ ok: false, reason: "storage-error" });
  });

  it("同期の throw を storage-error に変え、元のメッセージを含めない", async () => {
    const result = await guardStorage(() => {
      throw new Error(SECRET_MESSAGE);
    });

    expect(result).toStrictEqual({ ok: false, reason: "storage-error" });
  });
});
