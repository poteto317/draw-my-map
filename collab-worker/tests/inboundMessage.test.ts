import { readInboundMessage } from "../src/inboundMessage";

describe("readInboundMessage", () => {
  it("上限ちょうどの byte 列はそのまま返し、1 byte 超えると too-large", () => {
    const data = new Uint8Array(4);
    expect(readInboundMessage(data, 4)).toEqual({ kind: "data", data });
    expect(readInboundMessage(new Uint8Array(5), 4)).toEqual({ kind: "too-large" });
  });

  it("ArrayBuffer は Uint8Array にして返し、byteLength で上限と比べる", () => {
    const result = readInboundMessage(new Uint8Array([1, 2, 3]).buffer, 3);
    expect(result).toEqual({ kind: "data", data: new Uint8Array([1, 2, 3]) });
    expect(readInboundMessage(new ArrayBuffer(4), 3)).toEqual({ kind: "too-large" });
  });

  it("文字列は UTF-8 にして返す", () => {
    expect(readInboundMessage("ab", 2)).toEqual({ kind: "data", data: new TextEncoder().encode("ab") });
  });

  it("文字列の length が上限を超えると too-large", () => {
    expect(readInboundMessage("abc", 2)).toEqual({ kind: "too-large" });
  });

  it("文字列の length は上限以内でも UTF-8 の byte 数が上限を超えると too-large", () => {
    // "あ" は length 1、UTF-8 で 3 byte
    expect(readInboundMessage("あ", 2)).toEqual({ kind: "too-large" });
    expect(readInboundMessage("あ", 3)).toEqual({ kind: "data", data: new TextEncoder().encode("あ") });
  });

  it("文字列・ArrayBuffer・Uint8Array 以外は ignored", () => {
    expect(readInboundMessage(null, 10)).toEqual({ kind: "ignored" });
    expect(readInboundMessage(123, 10)).toEqual({ kind: "ignored" });
    expect(readInboundMessage({ byteLength: 1 }, 10)).toEqual({ kind: "ignored" });
  });
});
