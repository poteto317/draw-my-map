import {
  EXCHANGE_MAX_FILE_BYTES,
  EXCHANGE_MAX_ITEMS,
} from "@/domain/exchange/exchangeLimits";
import type { ForestItem } from "@/domain/nodes/nodeForestInsertion";
import {
  formatOutlineImportSuccess,
  formatOutlineInsertFailure,
  OUTLINE_ROOT_TARGET_LABEL,
  OUTLINE_TOO_LONG_MESSAGE,
} from "@/domain/outline/outlineMessages";
import type { ForestInsertionFailureReason } from "@/domain/nodes/nodeForestInsertion";
import { forestDepthStats } from "@/domain/exchange/exchangePreview";

function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

export const EXCHANGE_OPML_LOSSY_NOTICE =
  "OPML では tags・links・座標・レイアウトなどは取り込まれません。label と note のみがマップに追加されます。";

export const EXCHANGE_XMIND_LOSSY_NOTICE =
  "XMind ではタグ・色・アイコン・座標・関係線・画像・マーカー・detached／summary・HTML ノートなどは取り込まれません。ラベルと平文ノートのみがマップに追加されます。";

export const EXCHANGE_FREEMIND_LOSSY_NOTICE =
  "FreeMind ではアイコン・色・タグ・座標・クラウド・矢印リンクなどは取り込まれません。ラベルとノートのみがマップに追加されます。";

export const EXCHANGE_ROOT_TARGET_LABEL = OUTLINE_ROOT_TARGET_LABEL;

export function formatExchangeDecodeError(reason: string): string {
  switch (reason) {
    case "empty":
      return "取り込める内容がありません。ファイルを選び直してください。";
    case "invalid-xml":
      return "OPML として読み取れません。XML の形式を確認してください。";
    case "freemind-invalid-xml":
      return "FreeMind として読み取れません。XML の形式を確認してください。";
    case "missing-body":
      return "OPML に body がありません。ファイルを選び直してください。";
    case "missing-header":
      return "CSV/TSV の1行目に id, parentId, label, importance, note, tags のヘッダーが必要です。";
    case "unclosed-quote":
      return 'CSV/TSV の引用符（"）が閉じられていません。ファイルを確認してください。';
    case "too-long":
      return OUTLINE_TOO_LONG_MESSAGE;
    case "file-too-large":
      return `ファイルが大きすぎます（${formatCount(EXCHANGE_MAX_FILE_BYTES)}バイト以内）。`;
    case "xmind-legacy":
      return "この版の XMind（content.json）に非対応です。旧形式（content.xml）は取り込めません。";
    case "xmind-requires-bytes":
      return "XMind はバイナリ（.xmind）として読み込んでください。テキスト経路では扱えません。";
    case "invalid-zip":
      return "XMind の ZIP として読み取れません。ファイルを確認してください。";
    case "invalid-json":
      return "XMind の content.json を読み取れません。ファイルを確認してください。";
    case "invalid-root":
      return "XMind の content.json の構造が不正です。ファイルを確認してください。";
    default:
      if (reason.startsWith("too-many-items:")) {
        const count = Number(reason.slice("too-many-items:".length));
        return `ノードが多すぎます（${formatCount(EXCHANGE_MAX_ITEMS)}件以内）。現在 ${formatCount(count)} 件です。`;
      }
      return reason.startsWith("行")
        ? `CSV/TSV を読み取れません。${reason}`
        : `ファイルを読み取れません。${reason}`;
  }
}

export function formatExchangePreviewSummary(items: readonly ForestItem[]): string {
  const { rootCount, maxDepth } = forestDepthStats(items);
  return `追加するノード: ${formatCount(items.length)}件（一番上の階層: ${formatCount(rootCount)}件、最も深い階層: ${formatCount(maxDepth + 1)}段目）`;
}

export function formatExchangeImportSuccess(count: number): string {
  return formatOutlineImportSuccess(count);
}

export function formatExchangeInsertFailure(reason: ForestInsertionFailureReason): string {
  return formatOutlineInsertFailure(reason);
}