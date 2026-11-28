import { decodeCsv, defaultDelimiterFromFileName } from "@/domain/exchange/csvTsvCodec";
import {
  isExchangeItemCountTooLarge,
  isExchangeTextTooLong,
} from "@/domain/exchange/exchangeLimits";
import { decodeFreemind } from "@/domain/exchange/freemindCodec";
import { decodeOpml } from "@/domain/exchange/opmlCodec";
import { decodeXmind } from "@/domain/exchange/xmindCodec";
import type { ForestItem } from "@/domain/nodes/nodeForestInsertion";

export type ExchangeFormatEntry = "opml" | "csv-tsv" | "xmind" | "freemind";

export type ParsedExchange = {
  items: ForestItem[];
  warnings: readonly string[];
};

export type ParseExchangeResult =
  | { ok: true; parsed: ParsedExchange }
  | { ok: false; reason: string };

export { defaultDelimiterFromFileName };

function rejectIfTooManyItems(items: readonly { label: string }[]): ParseExchangeResult | null {
  if (isExchangeItemCountTooLarge(items.length)) {
    return { ok: false, reason: `too-many-items:${items.length}` };
  }
  return null;
}

function toParsedExchange(
  items: ForestItem[],
  warnings: readonly string[] | undefined,
): ParseExchangeResult {
  const tooMany = rejectIfTooManyItems(items);
  if (tooMany) return tooMany;
  return {
    ok: true,
    parsed: {
      items,
      warnings: warnings ?? [],
    },
  };
}

export function parseExchangeContent(
  text: string,
  entry: ExchangeFormatEntry,
  delimiter: "," | "\t",
): ParseExchangeResult {
  // ZIP を text 経路に落とさない（L-002 / バイナリ分離）
  if (entry === "xmind") {
    return { ok: false, reason: "xmind-requires-bytes" };
  }

  if (isExchangeTextTooLong(text)) {
    return { ok: false, reason: "too-long" };
  }

  if (entry === "opml") {
    const result = decodeOpml(text);
    if (!result.ok) return { ok: false, reason: result.reason };
    return toParsedExchange(result.items, []);
  }

  if (entry === "freemind") {
    const result = decodeFreemind(text);
    if (!result.ok) return { ok: false, reason: result.reason };
    return toParsedExchange(result.items, result.warnings);
  }

  const result = decodeCsv(text, delimiter);
  if (!result.ok) return { ok: false, reason: result.reason };
  return toParsedExchange(result.items, result.warnings);
}

/** XMind (.xmind ZIP) 専用。text 経路には載せない。 */
export function parseExchangeXmind(bytes: ArrayBuffer | Uint8Array): ParseExchangeResult {
  const result = decodeXmind(bytes);
  if (!result.ok) return { ok: false, reason: result.reason };
  return toParsedExchange(result.items, result.warnings);
}
