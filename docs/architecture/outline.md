# アウトライン編集と書き出し

[設計概要と依存関係に戻る](overview.md)

## アウトライン編集（Phase 15・候補004）

`MapEditor`がUI状態`map | outline`（初期map）を持ち、中央の`MapStage`と`OutlineEditor`を排他的にマウントします。outline中はcanvasのwindowショートカット/clipboard/ジェスチャーとhidden選択解除処理が残りません。右の`IllustrationPanel`、選択ID、共通ヘッダーと既存通知は共用します。outlineヘッダーではcanvas用検索・解像度・構造操作を隠します。

単一の`useNodes`がnodes/layoutMode・履歴・選択・revisionを所有し、`useMapPersistence`も同じ1つをモードに関係なく常時保持します。保存には全正本を渡し続けます。JSON/画像の書き出しには、正本を書き出しの対象（全件・表示中・選択）で絞ったノードを渡します。モード・draft・focusは保存と履歴に含めません。全置換はrevisionでdraftを失効、別マップと保護モードは既存editor寿命で終了、dialogは既存inert/editorShortcutsEnabledへ委譲します。保存失敗の編集保持・既存通知・JSON救出・flush・競合保護を迂回しません。

- `domain/outline/outlineRows.ts`: 全正本の先行順・深さ・ID索引・全ID集合と構造異常をO(n)の明示スタックで導出。表示のフィルターを入力にせず、正本を書き換えません。
- `useOutlineLabelDraft`: revision/ID/元ラベルとenabledの検証、入力と一重確定の同期ガード、失効を所有します。
- `useOutlineEditorActions`: 既存useNodes APIを1操作1回で呼び、戻り値を見て追加編集/削除後focusと通知へ進みます。構造操作へ全ID集合を渡し、canvasには従来の可視集合を維持します。
- `OutlineEditor/OutlineToolbar`: 全行の平坦DOM、深さ12までの字下げと実深さ、textarea・局所キー・可否・roving Tab入口・一覧scroll/focusを担います。仮想化と新たな件数制限はありません。
- `useOutlineCanvasReturn`: 既存resolveNodeSearchRevealで選択の祖先/解像度を調整し、初期viewport基準でcanvasへ戻します。以前のパン/ズーム位置は引き継ぎません。

canvasフォーカスは`MapEditor`内の1つの`useRevisionScopedNodeRequest(documentRevision)`へ統一します。検索の`useNodeSearchNavigation`と`useOutlineCanvasReturn`は必須の`issueFocusRequest`を受け、MapStageは共通requestだけを消費します。mode変更前の`clearRequest`は過去の要求を消しつつsequenceを維持し、検索→復帰・復帰→初回検索の衝突と古い要求の再生を防ぎます。outline局所focusは別のrevision付き要求であり、canvas要求を上書きしません。

1万行の森/鎖は導出自動テストの対象ですが、全DOM行の実操作感・狭幅・実IMEはブラウザ確認V節で未確認として区別しています。新しい保存形式は追加していません。

## アウトライン書き出し（Phase 15・候補005）

`useOutlineExport` は `useMapEditorExport` が呼び、map / outline 共通の `OutlineExportControls` のボタンから書き出します。渡すのは、書き出しの対象で絞り、対象に無い親を外したノード（`exportDocumentNodes`）と現在のマップ名です。対象が空なら警告を出します。対象があれば書き出し用の整形処理を `import()` し、表示と共通の `buildOutlineRows` で操作時のノードから行を作ります。保存失敗・保護モードでも書き出せます。

`formatOutlineRows` は構造異常と空を判定し、ラベル正規化後に全行の UTF-16 長を安全整数・100万の上限で検査します。合格後だけ2スペース字下げの `.md` / `.txt` 文字列を組み立てます。`downloadOutlineText` が UTF-8 Blob、既存の安全なマップ名とローカル日時を使ったファイル名を決め、object URL・クリック・`finally` での URL 解放は共通の `downloadBlob`（`services/download/`）が受け持ちます。フックは書き出し専用通知を既存の保存・JSON・画像通知と独立して保持します。成功はダウンロード関数の正常復帰後だけで、ディスク保存完了ではありません。正本・履歴・選択・保存形式は変更しません。
