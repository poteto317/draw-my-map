# CSV・TSV の解析処理をプレビュー時に読み込む実装計画

**目的**　[かんばん #221](https://scrum-board-ajs5phscdq-an.a.run.app/items/221?project=5) と[設計](../specs/2026-12-30-lazy-csv-import-design.md) に沿って、CSV・TSV のテキストの読み込みが成功したら既定の区切り文字を決める関数だけを使い、初期表示に含まれる CSV の解析処理を減らす。

**構成**　区切り判定を独立したドメイン関数にする。取り込みフックは同期的にこの関数を使い、プレビューでは既存の動的読み込みを使う。パスはリポジトリ直下、npm コマンドは `client` 基準。

## Global Constraints

- Node.js 24、既存の TypeScript、Jest、React Testing Library と Next.js を使用する。依存は追加しない。実装前にテストの失敗を確認する。
- ファイル名の末尾が大文字と小文字を区別せずに `.tsv` ならタブ、それ以外はカンマ。判定を 1 か所に置く（L-8193）。手動変更、選び直し、プレビューの再入力や失敗、ほかの形式、書き出しの挙動を維持する。
- フック、入力状態、区切り判定からデコーダーやパーサーへの値の静的 import と再エクスポートを避ける（L-7523、L-7909）。型参照は維持する。解析は既存のプレビュー経路を使い、取得後の解析結果まで検証する（L-716）。実測は各ビルドが参照するファイルを対象にする（L-064）。
- 各タスクを別の担当者が実施し、独立した仕様と品質のレビュー完了後に次へ進む。親が設計と計画、実装とテスト、仕様と履歴に分けてコミットする。

## Review Focus

1. ファイル読取後の区切り判定と手動変更を同期的に処理し、CSV のデコーダーが初期表示やファイル設定時に評価されなくなったか。直接・間接の参照をどの検査で検出できるか。
2. 取り込みと書き出しの既存テストを保ち、実際のプレビュー結果と本番ビルドの読み込み順を確認したか。`.tsv` など複数の用途がある文字列から誤った結論を出していないか。

### Task 1: 区切り判定をデコーダーから分離してプレビューまで読み込みを遅らせる

**Files**　`client/src/domain/exchange/csvTsvDelimiter.ts`（新規）、`client/src/domain/exchange/csvTsvCodec.ts`、`client/src/hooks/useExchangeImport.ts`、`client/src/hooks/__tests__/useExchangeImport.test.tsx`、`client/src/hooks/__tests__/useMapEditorExport.lazy.test.tsx`、`client/src/hooks/__tests__/useExchangeImport.lazy.test.tsx`（新規）。関数単体のテストは必要に応じて `client/src/domain/exchange/__tests__/csvTsvDelimiter.test.ts` に分ける。

**Interfaces**　`@/domain/exchange/csvTsvDelimiter` が従来と同じ `defaultDelimiterFromFileName(fileName: string): "," | "\t"` を提供する。`csvTsvCodec` は `decodeCsv` と解析の型を維持する。`useExchangeImport` の戻り値は変えない。

- [x] RED　デコーダーを先に評価しない独立テストで `jest.doMock` と `jest.requireActual` などを使い、取り込みフックの読み込み・表示・ファイル設定を通して現在の早期評価を検出する。`from` のない副作用 import や間接参照も検出するため、デコーダーの初回評価を記録する。プレビュー前は 0 回、成功後は 1 回で、実データの親子関係が得られることを検査する。新しいモジュールの不在だけが失敗理由にならないようにする。
- [x] RED　既存テストの静的 import を要求する部分を改め、`hasRuntimeImport` 等でデコーダーやパーサーへの静的な値の参照を検査する。`export *` による再公開も防ぐため、実際に読み込んだ `csvTsvCodec` と `parseExchangeContent` のどちらにも `defaultDelimiterFromFileName` が含まれないことを確認する。従来のパーサーの動的読み込み、書き出し側のエンコーダーの分離の検査を維持する。拡張子の大小、混在表記、複数拡張子、拡張子なし、手動変更後の再選択を固定する。
- [x] GREEN　外部依存のないドメイン関数へ既定の区切り判定を移し、フックは直接参照する。元のモジュールからは再公開しない。モックとテスト内の参照元も更新する。CSV の解析本体と動的なプレビュー経路は保つ。
- [x] `npm test -- --runInBand exchange csvTsv useMapEditorExport parseExchangeContent`、`npm run typecheck` と変更ファイルの lint を通す。親が `npm run build` し、初期 JavaScript と遅延分を測定する。端末内の Chrome で混在表記の TSV と CSV のプレビュー、手動上書き、マップへの追加、各段階の取得ファイルを変更前後で比較する。`/` の初回プレビュー直前から結果表示までに Chrome が新たに取得した JavaScript のファイルだけを集計し、別のルートの初期ファイルを含めずに Task 2 へ渡す。

### Task 2: 区切り判定の参照先、検証範囲と ROADMAP.md を更新する

**Files**　`docs/architecture/exchange.md`、`docs/specifications/api.md`、`docs/specifications/features.md`、`docs/roadmap-history.md`、`ROADMAP.md`。

**Interfaces**　Task 1 の区切り判定の参照先とデコーダーの読み込み条件、親が比較したビルドと Chrome の結果を使う。

- [x] 設計と API 仕様を新しい参照元・同期判定・プレビューでの解析に合わせる。機能仕様で、#216 の書き出し検証と #221 の取り込み検証の範囲を区別する。
- [x] 履歴に測定箇所・条件・結果をまとめ、ロードマップの最終更新、現在地、完了欄を整える。未完了の #205、進行中の Phase、次の未完了項目と履歴へのリンクを維持する。リンク先と `git diff --check` を確認する。

レビュー後とマージ前に親が `client` で `npm ci` と `npm run verify` を実行し、測定結果も最終ビルドで再確認する。
