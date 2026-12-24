# ファイルのダウンロードの処理を 1 つにまとめる

カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/194?project=5

## 問題

Blob の URL を作り、`a` 要素を押し、`finally` で URL を解放する同じ処理が、画像・交換形式・箇条書き・マップの JSON・一括バックアップの 5 つのファイルにある。違うのは MIME とファイル名だけ。ブラウザへの対応で解放の時機などを変えるときに、5 か所を直すことになる。

## 決めたこと

- **`services/download/downloadBlob.ts` に `downloadBlob(blob: Blob, fileName: string): void` を置く。** `downloadMapImage` を移して改名したもので、処理は変えない。
- `services/imageExport/mapImageDownload.ts` は消し、使っている 3 つのフック（PNG・SVG・HTML の書き出し）は `downloadBlob` を使う。画像のためという名前で HTML にも使われているので、別名は残さない。
- `downloadExchangeText`・`downloadOutlineText`・`downloadMapJson`・`downloadLibraryBackup` は `downloadBlob` を呼ぶ。MIME とファイル名の決め方、関数の名前と引数は変えない。

## 保つ振る舞い

ダウンロードされるファイルの中身・MIME・名前。例外が起きても URL を解放し、例外は呼び出し元へ伝えること。

ファイル名を作る処理は、これまで URL を作った後に動いていたが、作る前に動くようになる。ファイル名を作る関数は例外を投げないので、結果は変わらない。

## テスト

- `downloadBlob`: 今の `mapImageDownload.test.ts` を移す（渡した Blob で URL を作る、ファイル名、クリックで例外が起きても解放し、例外を伝える）。順序の検査は今は無いので、作成 → クリック → 解放の順を足す。
- 4 つの関数の既存の検査は変えず、足りない検査を足す。交換形式の 3 形式の MIME と中身、マップの JSON と一括バックアップの中身は、今は確かめていない。どれも置き換える前のコードで通ることを先に確かめる。
- `mapImageDownload` をモックしている画面とエディターのテスト、共有の補助（`app/testing/pageModuleMocks.ts`・`components/map/testing/mapEditorSetup.tsx`）は、モックの参照先と名前だけを変える。
- モックの範囲が広がる。これまで `mapImageDownload` のモックは画像と HTML だけを止めていたが、`downloadBlob` のモックは JSON・交換形式・箇条書き・バックアップも止める。`pageMapLibrarySwitch.test.tsx` の「名前を「旅行/計画」に変えると…」は、JSON だけ本物のダウンロードを通して `a` 要素のファイル名を見ているので、このままでは失敗する。このテストだけは、`downloadBlob` のモックが受け取った 3 つのファイル名（JSON・SVG・PNG）を確かめる形に変える。`a` 要素にファイル名が付くことは `downloadBlob` のテストが確かめる。

## 文書

- `docs/architecture/services.md`（`mapImageDownload.ts` の記述と、4 つの関数の記述）。
- `docs/architecture/outline.md`（`downloadOutlineText` が URL の解放まで受け持つという記述）。
- `docs/architecture/overview.md` のディレクトリの一覧に `services/download/` を足す。
- `docs/specifications/api.md`（`downloadOutlineText` が URL の作成・クリック・解放を担当するという記述）。
- `client/README.md` のディレクトリの一覧（`imageExport/` の説明と、`download/` の行）。

## 対象外

- 印刷（`printMapSvg.ts`）と画像の読み込み（`loadMapSvgImage.ts`）で使う URL。解放する時機が違う。
