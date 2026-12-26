import type { CommandDefinition, CommandId } from "@/domain/commands/commandTypes";

function define(
  id: CommandId,
  categoryId: CommandDefinition["categoryId"],
  categoryLabel: string,
  label: string,
  // 性質の指定を忘れると保護モードでも実行できてしまうため、既定値を置かず必ず渡させる
  options: Pick<CommandDefinition, "requiredViewMode" | "mutatesDocument" | "blockedInCollab"> & {
    readonly aliases?: readonly string[];
    readonly opensDialog?: boolean;
  },
): CommandDefinition {
  return {
    id,
    categoryId,
    categoryLabel,
    label,
    aliases: options.aliases ?? [],
    opensDialog: options.opensDialog ?? false,
    requiredInV1: true,
    requiredViewMode: options.requiredViewMode,
    mutatesDocument: options.mutatesDocument,
    blockedInCollab: options.blockedInCollab,
  };
}

export const COMMAND_CATALOG: readonly CommandDefinition[] = Object.freeze([
  define("view.map", "view", "表示", "マップ表示へ切替", {
    requiredViewMode: null,
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("view.outline", "view", "表示", "アウトライン表示へ切替", {
    requiredViewMode: null,
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("view.fit-all", "view", "表示", "全体に合わせる", {
    aliases: ["フィット"],
    requiredViewMode: "map",
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("view.fit-selection", "view", "表示", "選択に合わせる", {
    requiredViewMode: "map",
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("view.focus-branch", "view", "表示", "枝に集中", {
    requiredViewMode: "map",
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("view.focus-clear", "view", "表示", "集中表示を終了", {
    requiredViewMode: "map",
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("view.expand-subtree", "view", "表示", "枝を一括展開", {
    requiredViewMode: "map",
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("view.collapse-subtree", "view", "表示", "枝を一括折りたたみ", {
    requiredViewMode: "map",
    mutatesDocument: false,
    blockedInCollab: false,
  }),

  define("edit.undo", "edit", "編集", "元に戻す", {
    aliases: ["Undo"],
    requiredViewMode: null,
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("edit.redo", "edit", "編集", "やり直す", {
    requiredViewMode: null,
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("edit.duplicate-branch", "edit", "編集", "枝を複製", {
    requiredViewMode: "map",
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.delete-node-only", "edit", "編集", "ノードだけ削除", {
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.insert-parent", "edit", "編集", "親を挿入", {
    requiredViewMode: "map",
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.move-sibling-up", "edit", "編集", "兄弟を上へ", {
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.move-sibling-down", "edit", "編集", "兄弟を下へ", {
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.indent", "edit", "編集", "階層を下げる", {
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.outdent", "edit", "編集", "階層を上げる", {
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.open-label-replace", "edit", "編集", "ラベルを一括置換…", {
    aliases: ["一括置換"],
    opensDialog: true,
    requiredViewMode: "map",
    mutatesDocument: true,
    blockedInCollab: true,
  }),
  define("edit.open-branch-move", "edit", "編集", "枝を別マップへ移動…", {
    aliases: ["枝を移動"],
    opensDialog: true,
    requiredViewMode: "map",
    mutatesDocument: true,
    blockedInCollab: true,
  }),
  define("edit.open-node-split", "edit", "編集", "ノードを分割…", {
    opensDialog: true,
    requiredViewMode: "map",
    mutatesDocument: true,
    blockedInCollab: true,
  }),
  define("edit.open-node-merge", "edit", "編集", "ノードを統合…", {
    opensDialog: true,
    requiredViewMode: "map",
    mutatesDocument: true,
    blockedInCollab: true,
  }),
  define("edit.open-ai-branch-summary", "edit", "編集", "枝を要約してメモに入れる（AI）…", {
    aliases: ["AI", "要約"],
    opensDialog: true,
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.open-ai-importance", "edit", "編集", "重要度を提案（AI）…", {
    aliases: ["AI", "重要度"],
    opensDialog: true,
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.open-ai-child-candidates", "edit", "編集", "子の候補を提案（AI）…", {
    aliases: ["AI", "子候補"],
    opensDialog: true,
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.open-ai-classify-reorder", "edit", "編集", "分類・並べ替えを提案（AI）…", {
    aliases: ["AI", "分類"],
    opensDialog: true,
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.open-ai-duplicates", "edit", "編集", "重複・類似を検出（AI）…", {
    aliases: ["AI", "重複"],
    opensDialog: true,
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.open-ai-missing-perspectives", "edit", "編集", "不足観点を提案（AI）…", {
    aliases: ["AI", "観点"],
    opensDialog: true,
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.register-part", "edit", "編集", "選択を部品に登録…", {
    aliases: ["部品登録"],
    opensDialog: true,
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.insert-part", "edit", "編集", "部品を挿入…", {
    aliases: ["部品挿入"],
    opensDialog: true,
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("edit.delete-part", "edit", "編集", "部品を削除…", {
    aliases: ["部品削除"],
    opensDialog: true,
    requiredViewMode: null,
    mutatesDocument: true,
    blockedInCollab: false,
  }),

  define("voice-input.start", "edit", "音声", "音声入力を開始", {
    requiredViewMode: null,
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("voice-input.stop", "edit", "音声", "音声入力を停止", {
    requiredViewMode: null,
    mutatesDocument: false,
    blockedInCollab: false,
  }),

  define("learn.start", "edit", "学習", "学習を開始", {
    requiredViewMode: null,
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("learn.end", "edit", "学習", "学習を終了", {
    requiredViewMode: null,
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("learn.reset-progress", "edit", "学習", "学習の進捗をリセット…", {
    opensDialog: true,
    requiredViewMode: null,
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("learn.generate-cards", "edit", "学習", "復習カードを生成", {
    requiredViewMode: null,
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("learn.open-cards", "edit", "学習", "復習カードを開く", {
    opensDialog: true,
    requiredViewMode: null,
    mutatesDocument: false,
    blockedInCollab: false,
  }),

  define("search.focus-in-map", "search", "検索", "マップ内検索へフォーカス", {
    requiredViewMode: "map",
    mutatesDocument: false,
    blockedInCollab: false,
  }),
  define("search.open-cross-map", "search", "検索", "全マップ検索…", {
    opensDialog: true,
    requiredViewMode: null,
    mutatesDocument: false,
    blockedInCollab: false,
  }),

  define("outline.add-root", "outline", "アウトライン", "ルート追加", {
    requiredViewMode: "outline",
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("outline.add-child", "outline", "アウトライン", "子を追加", {
    requiredViewMode: "outline",
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("outline.add-sibling", "outline", "アウトライン", "兄弟を末尾に追加", {
    requiredViewMode: "outline",
    mutatesDocument: true,
    blockedInCollab: false,
  }),
  define("outline.begin-edit", "outline", "アウトライン", "ラベル編集", {
    requiredViewMode: "outline",
    mutatesDocument: true,
    blockedInCollab: false,
  }),
]);

const CATALOG_BY_ID = new Map(COMMAND_CATALOG.map((def) => [def.id, def]));

export function getCommandDefinition(id: CommandId): CommandDefinition | undefined {
  return CATALOG_BY_ID.get(id);
}
