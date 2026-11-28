# Phase 30 候補071: 単体HTML書き出し（かんばん #58）

## 背景

ROADMAP 候補071「単体HTML書き出し」— サービスへ接続せず、ブラウザで閲覧できる成果物にする。Phase 30 カード #35（OPML+CSV）の非目標だった配布系のうち、PDF（067）の次の残件。共有リンク（サーバ必須）とは別物。

既存の PNG／SVG／PDF はすべて `createMapSvgExport` の決定論的 SVG を起点とする（Pixi／画面 DOM のスクショではない）。本機能も同じ経路を再利用する。

## 決めたこと（ユーザー確認済み・推奨採用）

1. **成果物**: 単一 `.html` ファイル。中に SVG を埋め込み、オフラインで開ける静的ページ。パン／ズームなし。ビューポートに全体フィット（CSS で `max-width` / `max-height` 100%、縦横比維持）。
2. **描画経路**: 既存 `createMapSvgExport` → SVG 文字列を HTML 文書へ埋め込み。Canvas／Pixi キャプチャは使わない。
3. **スコープ**: SVG／PDF と同じ（`all` / `visible`）。`selection` では HTML 書き出し不可（`ExportFormat` の利用可否を SVG と同型にする）。
4. **表現範囲**: 既存 SVG 相当（親子線・ラベル・許可イラスト）。関連線・グループ枠・ノート本文・ツアーは非目標（lossy 案内は出さない。SVG と同じ見た目）。
5. **入口**: 既存画像書き出し群（`MapImageExportControls` 近傍）に「HTML書き出し」ボタン。設定ダイアログなし。クリックで即ダウンロード。
6. **安全性・オフライン**: CDN／外部フォント／API／ネットワーク参照なし。文書組み立ては DOM API（`createElement` / `textContent` / `append`）または同等のエスケープ済み文字列結合。`innerHTML` への生ラベル直書き禁止。SVG 内ラベルは既存 `escapeMapXmlText` 経路を維持。
7. **ファイル名・MIME**: `createMapImageFileName` 系に `html` を足すか同等。`text/html;charset=utf-8` の Blob でダウンロード（既存 `downloadMapImage` 再利用可）。
8. **空・失敗**: ノード 0 件／bounds 不可は SVG と同型の warning（「書き出すノードがありません。」）。例外は error notice（「HTMLファイルを書き出せませんでした。」— SVG の「SVGファイルを書き出せませんでした。」と同型）。成功は status notice（「HTMLファイルを書き出しました。」）。成否を呼び出し側が誤認しない（L-001）。
9. **共同編集ガード**: `applyCollabOutlineExportBlock` と `ExportFormatControlsLike` に `html` スロットを SVG／PNG と同列で追加する（閲覧専用などで無効化されるなら同型）。
10. **スキーマ**: MapDocument V3 変更なし。新しい localStorage キーなし。
11. **文書**（更新対象を限定）:
    - `docs/specifications/features.md`: 概要表の Phase 30 行から「071 HTML は対象外」を外し、HTML 書き出しを追記。画像／印刷書き出しに近い節（または新設の短い 071 節）に仕様を書く。
    - 交換仕様（29／35 章本文・OPML/CSV/XMind の詳細）は本機能のスコープ外（「071 は対象外」の一文だけ削除／言い換え可）。
    - `ROADMAP.md` 候補071 を完了し、現在地を更新。
12. **検証**: Jest（jsdom）で HTML 文書生成（タイトル・埋め込み SVG・外部 URL 無し・危険文字のエスケープ）、形式可否、hook／UI 配線、および `collabOutlineExportBlocked` 時に HTML ボタンが無効・理由表示されること（既存 PNG／SVG と同型）。`client` で `npm run verify`。

## 非目標

- パン／ズーム／検索／折りたたみなどの対話ビューア
- MapDocument JSON の埋め込み・再取り込み
- 関連線・グループ・ノート・ツアーの描画
- CDN・外部フォント・サービス接続・共有リンク生成
- 選択スコープでの HTML 書き出し
- 印刷設定ダイアログ（PDF 専用のまま）
- サーバ側レンダリング

## アーキテクチャ（概要）

```
UI「HTML書き出し」
  → resolveExportNodes（既存・scope に従う）
  → createMapSvgExport(nodes)          // 既存
  → createStandaloneHtmlDocument(...)  // 新規: title + style + 埋め込み SVG
  → Blob(text/html) → downloadMapImage
```

- `ExportFormat` に `"html"` を追加。`ENABLED_FORMATS` の `all` / `visible` に含め、`selection` には含めない（SVG と同型）。
- 生成器は `services`（または `domain` の純関数 + `services` の Blob）に置き、UI／hook は薄い配線。
- HTML 骨格の例（概念。実装は DOM 組み立てまたはエスケープ済み結合）:

  - `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>…</title><style>…フィット用…</style></head><body>…svg…</body></html>`
  - `title` はマップ名（危険文字は textContent／エスケープ）。
  - body 直下に SVG マークアップを置く（既存 SVG 文字列はすでに XML エスケープ済み）。SVG を `img` の data URL にする必要はない（単一ファイル・オフライン・決定論のためインライン推奨）。

## 受け入れ

1. 「HTML書き出し」で `.html` がダウンロードされ、オフラインのブラウザで開ける。
2. 開いたページにマップの SVG（親子線・ラベル・許可イラスト）が表示され、ビューポートに収まる。
3. ネットワークタブ／ソース上に外部スクリプト・CDN・フォント URL・API 呼び出しが無い。
4. スコープが全件／表示中のときだけ有効。選択では無効（理由付き）。
5. 共同編集でアウトライン書き出しがブロックされているとき、HTML も無効（理由付き。PNG／SVG と同型）。
6. 空マップではダウンロードせず warning。
7. ラベルに `<` / `&` / 引用符を含むノードでもページが壊れず、表示が正しい。
8. `features.md`（上記の限定範囲）に 071 を追記し、ROADMAP 候補071 を完了。`npm run verify` 成功。

## 知見（手順 4）

- **L-001**: 空・失敗で成功 notice／ダウンロードを出さない。
- **L-722**: script 要素に JSON を埋め込まない設計だが、将来埋め込む場合は `<` / U+2028/2029 のエスケープ。本設計はインライン SVG のみ。
- **L-133**: 出力サイズ上限をバイトで測る必要が出たら `.length` ではなくバイト。本版は既存 SVG と同じく明示上限なし（既知制約として文書化可）。
- SVG ラベルの XSS／XML 破壊は既存 `escapeMapXmlText` を再利用。HTML の `title` も同等にエスケープ。
- 優先度 A の保存破壊系は本機能（読み取り専用の書き出し）では非該当。
