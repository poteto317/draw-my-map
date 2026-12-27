import type { LabelFontSize } from "@/types/labelFontSize";
import type { NodeImportance } from "@/types/nodeImportance";
import type { NodeKind } from "@/types/nodeKind";

// マップのノード。属性を足すときは、ノードの分割・統合での扱いを決めて見直す
// （domain/nodes/nodeSplit.ts の断片のノード、domain/nodes/nodeMerge.ts の applyPlanToSurvivor・planNodeMerge・isSameNodeMergePlan）。
// 任意の属性を足したら、domain/nodes/nodeAttributePolicy.ts の表（NODE_ATTRIBUTE_POLICY）と、
// domain/nodes/__tests__/nodeAttributePolicy.test.ts の見本（SAMPLE・DIFFERENT。全属性の往復と比較の検査）も更新する
// （足し忘れると型エラーになる。L-825）。
// 属性を値のまま写している次の場所も見直す: 枝の複製・コピー＆ペースト（domain/nodes/nodeSubtreeInsertion.ts の `...source`）、
// 保存形式の書き出しと検証（domain/persistence/mapDocumentNodeProjection.ts・mapDocumentNode.ts。
// コピー＆ペーストのクリップボードの形式も mapDocumentNode.ts を使う）、履歴・競合比較（domain/nodes/nodeEquality.ts の
// 比較表と domain/nodes/__tests__/nodeEquality.test.ts の changed・空値の見本）、親の挿入（domain/nodes/nodePlacement.ts の
// createParentNode）、検索（domain/search/nodeLabelSearch.ts）、
// キャンバスの描画（services/pixi/ の renderMapNodes.ts・renderNodeLabel.ts・renderNodeMarkers.ts）、アウトライン書き出し・画像書き出し。
// layoutPinned は locked と同型（true のみキー）。branchLayouts はノード属性ではなく文書級
export type Node = {
  id: number;
  parentId: number | null;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  importance: NodeImportance;
  // 縮小済みのイラストの data URL。無いノードでは、項目ごと持たない
  illustration?: string;
  // 詳細メモ（プレーンテキスト。上限は domain/nodes/nodeNote.ts の NODE_NOTE_MAX_LENGTH）。
  // 無いノード・空白だけのメモでは、項目ごと持たない。更新は domain/nodes/nodeNote.ts の replaceNodeNote。
  // 分割では元のノードにだけ残し、統合では選択中のメモを連結し、親の挿入では新しい親に持たせない
  note?: string;
  // 添付した URL（正規化した http/https の URL.href。最大 domain/nodes/nodeLink.ts の NODE_LINKS_MAX_COUNT 件、重複なし）。
  // 読み取り専用の配列で、書き換えずに作り直す。無いノードでは、項目ごと持たない（空配列も持たない）。
  // 更新は domain/nodes/nodeLink.ts の addNodeLink・removeNodeLink。分割では元のノードにだけ残し、統合では選択中の URL を
  // 配列順に重複を除いて連結し、複製・貼り付け・別マップへの移動では写し、親の挿入では新しい親に持たせない
  links?: readonly string[];
  // タグ（domain/nodes/nodeTag.ts の normalizeNodeTagName で正規化した名前。最大 NODE_TAGS_MAX_COUNT 件、各
  // NODE_TAG_MAX_LENGTH 文字。domain/shared/nameComparisonKey.ts の nameComparisonKey（U+200D・U+FE0E・U+FE0F の除去 → NFKC → 空白のまとめと trim → 小文字化 → NFKC）が同じものは持たない。表記は最初に入力したもの）。
  // 読み取り専用の配列で、書き換えずに作り直す。無いノードでは、項目ごと持たない（空配列も持たない）。
  // 更新は domain/nodes/nodeTag.ts の addNodeTag・removeNodeTag。分割では元のノードにだけ残し、統合では選択中のタグを
  // 配列順に同じタグとみなすものを除いて連結し、複製・貼り付け・別マップへの移動では写し、親の挿入では新しい親に持たせない。
  // 今は検索（domain/search/nodeLabelSearch.ts）・キャンバスの描画（services/pixi/ の renderMapNodes.ts・renderNodeLabel.ts・renderNodeMarkers.ts）・アウトライン書き出し・画像書き出しに
  // 使っていない。使うときは、それらと nameComparisonKey の規則をそろえる（NFKC と小文字化はノード検索の normalizeNodeSearchText と同じ。nameComparisonKey はさらに、NFKC の前に U+200D・U+FE0E・U+FE0F を除き、NFKC の後に空白をまとめて trim し、小文字化の後にもう一度 NFKC をかける）
  tags?: readonly string[];
  // 出典（タイトル必須・ページ任意・URL 任意。domain/nodes/nodeSource.ts の normalizeNodeSource で正規化。
  // 最大 NODE_SOURCES_MAX_COUNT 件。nodeSourceKey（タイトルの鍵は nameComparisonKey、ページ・URL は正規化値。無いときは空文字）が同じものは持たない）。
  // 読み取り専用の配列で、書き換えずに作り直す。無いノードでは、項目ごと持たない（空配列も持たない）。
  // 更新は domain/nodes/nodeSource.ts の addNodeSource・removeNodeSource（削除は index）。分割では元のノードにだけ残し、統合では選択中の出典を
  // 配列順に同じ出典とみなすものを除いて連結し、複製・貼り付け・別マップへの移動では写し、親の挿入では新しい親に持たせない。
  // 履歴・競合の同値判定（domain/nodes/nodeEquality.ts）は要素がオブジェクトなので areNodeSourcesEqual で比べる（links・tags の要素ごと === とは別）。
  // 今は検索（domain/search/nodeLabelSearch.ts）・キャンバスの描画（services/pixi/ の renderMapNodes.ts・renderNodeLabel.ts・renderNodeMarkers.ts）・アウトライン書き出し・画像書き出しに
  // 使っていない。使うときは、それらと nodeSourceKey の規則をそろえる
  sources?: readonly NodeSource[];
  // マップ間リンク（targetMapId 必須・targetNodeId 任意。domain/nodes/nodeMapLink.ts の normalizeNodeMapLink で正規化。
  // 最大 NODE_MAP_LINKS_MAX_COUNT 件。nodeMapLinkKey が同じものは持たない）。
  // 読み取り専用の配列で、書き換えずに作り直す。無いノードでは、項目ごと持たない（空配列も持たない）。
  // 更新は domain/nodes/nodeMapLink.ts の addNodeMapLink・removeNodeMapLink（削除は値一致）。分割では元のノードにだけ残し、統合では選択中のマップ間リンクを
  // 配列順に同じリンクとみなすものを除いて連結し、複製・貼り付け・別マップへの移動では写し、親の挿入では新しい親に持たせない。
  // 履歴・競合の同値判定（domain/nodes/nodeEquality.ts）は要素がオブジェクトなので areNodeMapLinksEqual で比べる
  mapLinks?: readonly NodeMapLink[];
  // 編集ロック。値があるノードでは true のみキーを持つ
  locked?: true;
  // 自動配置時の位置固定。true のみキーを持つ（欠落＝非固定）。locked とは別。
  // 分割では元のノードにだけ残し、統合では survivor-else-first、親の挿入では新しい親に持たせない。
  // 複製・clipboard は値コピー
  layoutPinned?: true;
  // ラベル文字サイズ（許可値は types/labelFontSize.ts の LABEL_FONT_SIZES: 12 | 14 | 18 | 24）。
  // 欠落・不正は標準 14（キー削除）。encode 時 14 はキー省略必須（projectLabelTextStyle）。
  // 分割では元のノードにだけ残し、統合では survivor-else-first、親の挿入では新しい親に持たせない。
  // 描画・アウトライン・画像書き出し・インライン編集で使う
  labelFontSize?: LabelFontSize;
  // ラベル太字。true のみキーを持つ（欠落＝通常）。規則は labelFontSize と同じ（policy・投影）
  labelBold?: true;
  // ラベル下線。true のみキーを持つ（欠落＝下線なし）。規則は labelFontSize と同じ（policy・投影）
  labelUnderline?: true;
  // 絵文字アイコン（書記素ちょうど1・CP1–16・Extended_Pictographic 必須。domain/nodes/nodeIcon.ts）。
  // 欠落＝無し。不正はキー削除。分割では元のノードにだけ残し、統合では survivor-else-first、親の挿入では新しい親に持たせない。
  // 描画・アウトライン・画像書き出しでラベル左に表示。検索一覧には出さない
  icon?: string;
  // ノード種別（types/nodeKind.ts の NodeKind）。欠落＝種別なし。不正はキー削除。
  // 分割では元のノードにだけ残し、統合では survivor-else-first、親の挿入では新しい親に持たせない。
  // 描画・アウトライン・画像書き出しで左端色バー。検索一覧には出さない
  kind?: NodeKind;
  // タスク（完了・期限・担当者。domain/nodes/nodeTaskAttributes.ts・nodeTaskUpdate.ts で正規化・更新。
  // 担当者・属性名は nodeTag.ts と同じ表記規則。無いノードでは項目ごと持たない）。
  // 分割では元のノードにだけ残し、統合では survivor-else-first（期限と担当者を合成しない）、
  // 親の挿入では新しい親に持たせない。複製・貼り付け・別マップへの移動では写す。
  // 永続化は mapDocumentNodeTaskAttributes.ts・投影は mapDocumentNodeProjection.ts。
  // 競合（mapConflict.ts）・履歴（mapHistory.ts）は task の全フィールドを比較する。
  // 検索（nodeLabelSearch.ts）・キャンバス描画のラベル（renderMapNodes.ts の進捗バッジのみ）・
  // アウトライン書き出し・画像書き出しにはタスク本文を載せない（設計書）。
  task?: NodeTask;
  // カスタム属性（最大 MAX_CUSTOM_ATTRIBUTES 件。domain/nodes/nodeTaskAttributes.ts・
  // nodeCustomAttributeUpdate.ts で正規化・更新。名前・選択肢は nodeTag.ts と同じ表記規則。
  // 無いノード・空配列は項目ごと持たない）。
  // 分割では元のノードにだけ残し、統合では union（同名は先勝ち・10件超は拒否）、
  // 親の挿入では新しい親に持たせない。複製・貼り付け・別マップへの移動では写す。
  // 永続化・投影・競合・履歴は task と同経路。検索・画像書き出し・アウトライン書き出しには載せない（設計書）。
  customAttributes?: readonly NodeCustomAttribute[];
};

// 出典 1 件。任意の page / url は無いときキーごと持たない。規則は domain/nodes/nodeSource.ts
export type NodeSource = {
  title: string;
  page?: string;
  url?: string;
};

// マップ間リンク 1 件。任意の targetNodeId は無いときキーごと持たない。規則は domain/nodes/nodeMapLink.ts
export type NodeMapLink = {
  readonly targetMapId: string;
  readonly targetNodeId?: number;
};

export type NodeTask = Readonly<{ completed: boolean; dueDate?: string; assignee?: string }>;

export type NodeCustomAttribute =
  | Readonly<{ name: string; type: "number"; value: number }>
  | Readonly<{ name: string; type: "date"; value: string }>
  | Readonly<{ name: string; type: "choice"; value: string; options: readonly string[] }>;
