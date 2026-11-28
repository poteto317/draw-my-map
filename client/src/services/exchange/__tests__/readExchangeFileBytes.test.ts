import {
  EXCHANGE_MAX_FILE_BYTES,
  EXCHANGE_MAX_TEXT_LENGTH,
} from "@/domain/exchange/exchangeLimits";
import { ExchangeFileReadError } from "@/services/exchange/readExchangeFileText";
import { readExchangeFileBytes } from "@/services/exchange/readExchangeFileBytes";

describe("readExchangeFileBytes", () => {
  it("FileReader の結果を ArrayBuffer で返す", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "a.xmind", {
      type: "application/octet-stream",
    });
    const bytes = await readExchangeFileBytes(file);
    expect(bytes).toBeInstanceOf(ArrayBuffer);
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("File.size が文字数上限のちょうど 3 倍までは読み込みを試みる", async () => {
    const file = new File([new Uint8Array([9])], "edge.xmind");
    Object.defineProperty(file, "size", {
      configurable: true,
      value: EXCHANGE_MAX_TEXT_LENGTH * 3,
    });
    const bytes = await readExchangeFileBytes(file);
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array([9]));
  });

  it("File.size が上限超過なら readAsArrayBuffer を呼ばず file-too-large で拒否する", async () => {
    const file = new File([new Uint8Array([1])], "big.xmind");
    Object.defineProperty(file, "size", {
      configurable: true,
      value: EXCHANGE_MAX_FILE_BYTES + 1,
    });
    const readAsArrayBuffer = jest.spyOn(FileReader.prototype, "readAsArrayBuffer");
    await expect(readExchangeFileBytes(file)).rejects.toEqual(
      expect.objectContaining({ reason: "file-too-large" }),
    );
    expect(readAsArrayBuffer).not.toHaveBeenCalled();
  });

  it("読み込み失敗時は ExchangeFileReadError(read-failed) で reject する", async () => {
    jest
      .spyOn(FileReader.prototype, "readAsArrayBuffer")
      .mockImplementation(function (this: FileReader) {
        this.onerror?.(new ProgressEvent("error") as ProgressEvent<FileReader>);
      });
    const file = new File([new Uint8Array([1])], "bad.xmind");
    await expect(readExchangeFileBytes(file)).rejects.toEqual(
      expect.objectContaining({ reason: "read-failed" }),
    );
    await expect(readExchangeFileBytes(file)).rejects.toBeInstanceOf(ExchangeFileReadError);
  });
});
