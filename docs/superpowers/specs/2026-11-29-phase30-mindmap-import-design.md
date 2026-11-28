# Phase 30 候補070: 他のマインドマップ形式の取り込み（かんばん #57）

## 背景

Phase 30 カード #35（OPML+CSV/TSV）の非目標だった「他形式」を、かんばん #57 として切り出して実装する。既存資産の移行が目的。既存の交換取込（`useExchangeImport` → `ForestItem[]` → `insertForest`）を拡張する。

## 決めたこと

1. **対象形式（優先順）**
   - **一次**: XMind `.xmind`（ZIP）。**Zen / 2020+ の `content.json` のみ**。ZIP 内に `content.json` が無ければ失敗（`content.xml` があっても読まない。エラー理由は「この版の XMind（content.json）に非対応／旧形式」）。
   - **二次**: FreeMind / Freeplane `.mm`（XML）。同一リリースに含める。
2. **書き出しは非目標**（取り込みのみ）。
3. **入口**: 既存の交換取込 UI を拡張。「XMind取り込み」「FreeMind取り込み」。入口・プレビュー・確定・追加先・Undo・保護／競合ガードは OPML/CSV と同型。
4. **lossy（共通）**: 階層＋ラベル必須。タグ・色・アイコン・座標・関係線・画像・マーカー・サマリー／フローティングは取り込まない。プレビューで案内（OPML と同型）。
5. **ノート**
   - XMind: `notes.plain.content`（文字列）のみ → `note`。HTML ノート・その他は無視（lossy）。
   - FreeMind: 子要素 `richcontent TYPE="NOTE"` のテキスト（タグ除去した平文）のみ → `note`。無ければノートなし。
6. **XMind 木の走査**: `rootTopic` から `children.attached` のみ再帰。`detached` / `summary` 等は無視（lossy 案内に含める）。ラベルは `title`（欠落・非文字列は空文字）。
7. **空・欠落（L-002 / OPML 同型）**: `sheets` が空、先頭シートに `rootTopic` が無い、または収集後 `items.length === 0` は **`{ ok: false, reason: "empty" }`**（マップ非変更）。成功扱いしない。
8. **複数シート**: **配列先頭（index 0）のみ**。残り件数があれば警告。active シートは見ない。
9. **`content.json` の根形**: (a) シート配列そのもの、または (b) `{ sheets: [...] }`。それ以外は失敗。
10. **ノート長**: 取り込んだ `note` が `NODE_NOTE_MAX_LENGTH` を超える場合は **末尾を切って載せ、警告**（行／ノードはスキップしない）。
11. **追加先**: 新しいルート（森）または開いた時点の主選択の子。成功は **1 Undo**。不正／空はマップ非変更。
12. **読取・上限（順序固定）**:
    1. `.xmind` は **ArrayBuffer／バイト読取**（`readAsText` / `setFile(text)` に ZIP を載せない）。`.mm` は既存テキスト読取。
    2. ファイルバイト ≤ `EXCHANGE_MAX_FILE_BYTES`。
    3. ZIP から **`content.json` エントリのみ**展開（他エントリは読まない）。エントリ未圧縮バイトが `EXCHANGE_MAX_FILE_BYTES` を超えたら拒否（`file-too-large`）。展開後文字列が `EXCHANGE_MAX_TEXT_LENGTH` を超えたら拒否（`too-long`）。ZIP 全体をメモリに載せない。
    4. ノード数 ≤ `EXCHANGE_MAX_ITEMS`。
    5. 依存は軽量 ZIP（例: `fflate`）。
13. **結果型**: `decodeXmind` / `decodeFreemind` は既存 codec と同型 `{ ok: true, items, warnings? } | { ok: false, reason }`。`parseExchangeContent`（またはバイナリ用の並列入口）も `ParseExchangeResult` 同型。失敗・空は insert しない（L-001）。
14. **スキーマ**: MapDocument V3 変更なし。新しい localStorage キーなし。
15. **文書**: `features.md` の Phase 30 交換節（現行 §35 周辺）に 070 を追記。`ROADMAP.md` 候補070 を完了。
16. **検証**: Jest（jsdom）で codec・振り分け・hook／UI 配線。最小 `content.json` を zip した fixture。`npm run verify`。

## 非目標

- XMind 旧 `content.xml` の解釈
- XMind / FreeMind 書き出し
- MindManager・Markdown 等
- カスタム属性列、コマンドパレット必須化
- 067 PDF / 071 HTML
- 複数シートの統合取込、active シート選択 UI

## アーキテクチャ（概要）

```
UI open(entry) → 読取(text|bytes) → decodeXmind|decodeFreemind → ForestItem[]
  → プレビュー → insertForest（既存）
```

- `ExchangeFormatEntry` に `"xmind" | "freemind"` を追加。
- 既存 `opml` / `csv-tsv` の挙動は変えない。

## 受け入れ

1. Zen/2020+ `.xmind`（`content.json`・1 シート）を取り込み、階層とラベルがマップに現れる。
2. 複数シート `.xmind` は先頭シートのみ取り込まれ、残りシートがある旨の警告が出る。
3. `.mm` を取り込み、階層とラベルがマップに現れる。ノート（上記経路）があれば `note` に載る。
4. `content.json` 無し（旧形式のみ等）はマップ非変更＋分かりやすいエラー。
5. lossy 案内がプレビューに出る。座標・アイコン・detached 等は載らない。
6. 追加先・1 Undo・入口ガードは OPML と同型。
7. `features.md` に 070 を追記し、ROADMAP 候補070 を完了。`npm run verify` 成功。

## 知見（手順 4）

- L-001 / L-002: decode 失敗・空は insert しない。成否を呼び出し元へ。
- 上限はバイト→展開後文字数→件数の順で先に掛ける。
- バイナリ経路とテキスト経路を混ぜて「常に text」前提を壊さない。
