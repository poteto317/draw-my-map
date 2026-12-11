/** @jest-environment node */

import { createHash } from "node:crypto";
import { shareDocumentJsonFromBytes } from "@/server/share/shareDocumentJsonFromBytes";

const json = '{"which":"current"}';
const bytes = new TextEncoder().encode(json);
const sha = createHash("sha256").update(bytes).digest("hex");

describe("shareDocumentJsonFromBytes", () => {
  it("一致する sha256 なら UTF-8 の文書を返す", () => {
    expect(shareDocumentJsonFromBytes(bytes, sha)).toEqual({
      ok: true,
      value: { documentJson: json },
    });
  });

  it("不一致は storage-error で、バイト列の中身を返さない", () => {
    const wrong = sha.slice(0, -1) + (sha.endsWith("a") ? "b" : "a");
    const result = shareDocumentJsonFromBytes(bytes, wrong);
    expect(result).toEqual({ ok: false, reason: "storage-error" });
    expect(JSON.stringify(result)).not.toContain("which");
  });

  it("空文字は照合せず文書を返す", () => {
    expect(shareDocumentJsonFromBytes(bytes, "")).toEqual({
      ok: true,
      value: { documentJson: json },
    });
  });

  it("空白だけの期待値は空扱いにせず storage-error", () => {
    expect(shareDocumentJsonFromBytes(bytes, " ")).toEqual({
      ok: false,
      reason: "storage-error",
    });
  });

  it("文字列でない期待値は照合せず文書を返す", () => {
    expect(shareDocumentJsonFromBytes(bytes, null)).toEqual({
      ok: true,
      value: { documentJson: json },
    });
  });
});
