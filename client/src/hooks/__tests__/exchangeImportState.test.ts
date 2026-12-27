import { EXCHANGE_MAX_TEXT_LENGTH } from "@/domain/exchange/exchangeLimits";
import { INITIAL_STATE, validateExchangeSource, type ImportState } from "@/hooks/exchangeImportState";

const EMPTY_MESSAGE = "取り込める内容がありません。ファイルを選び直してください。";
const TOO_LONG_MESSAGE = "テキストが長すぎます（1,000,000文字以内）。";
const AT_LIMIT = "a".repeat(EXCHANGE_MAX_TEXT_LENGTH);

describe("validateExchangeSource", () => {
  it.each<[string, Partial<ImportState>, string | null]>([
    ["XMind でバイト列があれば、文字列が空でも通す", { entry: "xmind", fileText: "", fileBytes: new ArrayBuffer(1) }, null],
    [
      "XMind でバイト列があれば、文字列が上限を超えていても通す",
      { entry: "xmind", fileText: `${AT_LIMIT}a`, fileBytes: new ArrayBuffer(1) },
      null,
    ],
    ["XMind でバイト列が無ければ、文字列があっても空とする", { entry: "xmind", fileText: "a", fileBytes: null }, EMPTY_MESSAGE],
    ["文字列の形式で空白だけなら、バイト列があっても空とする", { entry: "opml", fileText: " \n", fileBytes: new ArrayBuffer(1) }, EMPTY_MESSAGE],
    ["文字列の形式で上限ちょうどは通す", { entry: "freemind", fileText: AT_LIMIT }, null],
    ["文字列の形式で上限を超えたら拒む", { entry: "csv-tsv", fileText: `${AT_LIMIT}a` }, TOO_LONG_MESSAGE],
  ])("%s", (_name, source, expected) => {
    expect(validateExchangeSource({ ...INITIAL_STATE, screen: "input", ...source })).toBe(expected);
  });
});
