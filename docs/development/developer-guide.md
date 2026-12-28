# 開発者向けガイド

Draw My Map の開発に新しく参加する人が、最初の変更を安全に入れられるようにするための案内です。詳しい仕様と設計は、それぞれの文書へのリンクをたどってください。

- 機能の仕様: [features.md](../specifications/features.md)
- 設計とモジュールの責務: [architecture/overview.md](../architecture/overview.md)
- 保存形式: [data-model.md](../specifications/data-model.md)
- イラスト生成の API: [api.md](../specifications/api.md)
- 開発の運用ルール（計画・TDD・レビュー・コミット）: リポジトリ直下の [AGENTS.md](../../AGENTS.md)

---

## 1. セットアップ

### 1.1 必要なもの

- Node.js 24（リポジトリのルートの `.nvmrc`。CI と同じ）と npm 10 以上
- Node のメジャーを上げるときは、次のとおりに揃えます。
  - 揃える場所: ルートの `.nvmrc`、`client/package.json` と `collab-worker/package.json` の `engines.node`、`client/package.json` の `@types/node`、この節の Node.js の版、`README.md` と `collab-worker/README.md` の Node.js の行。
  - 漏れの確認: `grep -rnE --exclude-dir=node_modules --exclude-dir=superpowers 'Node\.js(\*\*:)? 2' --include='*.md' .`（`README.md` は `**Node.js**: 24` と書いているため、この形で探します）。
  - Dependabot: `.github/dependabot.yml` の `@types/node` のメジャー更新の `ignore` は、Node のメジャーを上げた後もそのまま残します（理由は同ファイルのコメント）。
- アプリ本体はすべて `client/` にあります。npm のコマンドは `client/` で実行します。

```bash
git clone https://github.com/poteto317/draw-my-map.git
cd draw-my-map/client
npm ci
npm run dev        # http://localhost:3000
```

### 1.2 イラスト生成（任意）

イラスト生成を試すときだけ、Cloudflare Workers AI の認証情報が必要です。設定しなくても、イラスト以外の機能はすべて動きます（イラストの生成は `not-configured` の通知になります）。

```bash
cp -n .env.example .env.local
# .env.local に CLOUDFLARE_ACCOUNT_ID と CLOUDFLARE_API_TOKEN を書く（コミットしない）
```

手順の詳細は [illustration-generation-setup.md](../setup/illustration-generation-setup.md) を参照してください。自動テストは Cloudflare に接続しません（後述の 3.4）。

### 1.3 よく使うコマンド

| コマンド | 内容 |
| :--- | :--- |
| `npm run dev` | 開発サーバー |
| `npm test` | Jest（全テスト）。`npx jest <パス>` で一部だけ実行できる |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint（Next.js と React Compiler 向けのルールを含む） |
| `npm run verify` | Tailwind のスキャン → lint → 型チェック → テスト（`--runInBand`）→ 本番ビルド。変更を終えたら必ず実行する |

`npm run verify` はビルドまで含むので時間がかかります。作業中は、変更したモジュールのテストと `npm run typecheck`・`npm run lint` を回し、最後に `verify` を流すのが効率的です。

### 1.4 GitHub Actions とローカル検証

このリポジトリの GitHub Actions は無効です。`.github/workflows/ci.yml` は実行されず、PR のチェックは 0 件になります。所有者が 2026-12-26 に、利用枠と費用を考えて無効のままにすると決めました。GitHub の[料金の説明](https://docs.github.com/en/billing/concepts/product-billing/github-actions)では、公開リポジトリでの標準ランナーの利用は無料で、利用枠も減りません（2026-12-26 に確認。`ci.yml` は標準ランナーだけを使います）。所有者は、これを踏まえたうえで無効を継続しました。`ci.yml` は再開に備えて残します。再開するかどうかは所有者が決めます。

代わりに、PR を出す前とマージの前に、次の検証を手元で実行します。コマンドは `ci.yml` と同じです。`ci.yml` は毎回すべてを実行しますが、手元では変更した場所の分だけを実行します。変更が文書だけのときは、場所にかかわらず検証は不要です（表の `docs/setup/` の行のファイルを除く）。それ以外で複数の行に当てはまるときは、そのすべてを実行します。

| 変更した場所 | 実行する場所 | コマンド |
| :--- | :--- | :--- |
| `client/` | `client/` | `npm ci`、`npm run verify` |
| `collab-worker/` | `collab-worker/` | `npm ci`、`npm run typecheck`、`npm test`。`client/` の行の検証も実行する（`client` のテストが Worker の定数を読むため） |
| `docs/setup/share-setup.md`、`docs/setup/*.sql` | `client/` | `npm ci`、`npm run verify`（`client` のテストが SQL を読むため） |
| `.github/workflows/`、`scripts/` の CI 方針検査 | リポジトリのルート | `ruby scripts/check_ci_policy.rb`、`ruby scripts/test_ci_policy.rb` |
| 両方のパッケージに効くファイル（`.nvmrc` など） | `client/` と `collab-worker/` | それぞれの行のコマンドすべて |
| 文書だけ（`client/` や `collab-worker/` の中の文書も含む） | なし | 不要 |

- Node.js は `.nvmrc` の版を使います。版が違っても `npm ci` は警告を出すだけで止まらないので、`node -v` で確かめます。手元の OS と CI の `ubuntu-24.04` の差は、この検証では確かめられません。
- CI 方針検査には Ruby が必要です。手元に無ければ、リポジトリのルートで Docker の公式イメージを使って実行できます（PowerShell の例）。

  ```powershell
  docker run --rm -v "${PWD}:/app:ro" -w /app ruby:3.4-slim sh -c "ruby scripts/check_ci_policy.rb && ruby scripts/test_ci_policy.rb"
  ```

- 自分以外が作った PR（Dependabot を含む）では、`npm ci` と検証が PR のコードを手元の権限で実行します。先に差分（`package.json` の `scripts`、lockfile の取得元とインストールスクリプト、設定、テスト）を読み、外部の人の PR は、認証情報や `.env.local` の無い使い捨ての環境で実行します。
- 実行した検証と結果、検証したコミットの ID、`node -v` の版を PR の本文に書きます。文書だけの変更では、「文書だけの変更のため該当なし」と書きます。
- マージの条件は、最新の `origin/main` を取り込んだ、マージする時点の PR の内容で、変更した場所の検証がすべて成功し、その結果が PR の本文にあることです。検証の後に PR か `main` のコードが変わったら再実行します。文書だけの追加の変更（表の `docs/setup/` の行のファイルを除く）では、再実行は不要です。文書だけの変更では、上の「該当なし」の記載があれば満たします。どの行にも当てはまらない変更（`.github/dependabot.yml` など）では、PR の本文に「該当する検証なし」と理由を書けば満たします。
- 文書だけの変更の免除は、CI の代わりの確認だけに効きます。[AGENTS.md](../../AGENTS.md) が実装計画の完了時に求める `npm run verify` は、文書だけの変更でも実行します。

#### main ブランチの保護

`main` ブランチには、force push と削除を禁止する Repository Ruleset（`protect-main`）を設定しており、管理者を含めたバイパスを許可していません。ただし、管理者権限による ruleset 自体の編集・削除や、fast-forward の直接 push は制限対象外で、主に誤操作の防止を目的としています。上記の方針で GitHub Actions が無効なため、CI の必須チェックは設定していません。Rebase マージ（`--admin` などの迂回なし）はそのまま通ります。

### 1.5 作業の進め方

- 作業はメインのチェックアウトで feature ブランチを切って進めます。git worktree は、同じリポジトリを別作業が実装中で使っている場合などの例外だけです（[AGENTS.md](../../AGENTS.md) の「実装完了後のブランチの扱い」）。
- 実装の前にテストを書き、失敗（RED）を確かめてから実装します（TDD）。
- コミットメッセージは Conventional Commits 形式（例: `feat(map): ...`、`test(server): ...`）です。
- 機能を実装し終えたら、同じブランチで `ROADMAP.md` のチェックと「現在地」を更新します。実装していない項目は完了にしません。

---

## 2. 主要な流れ

### 2.1 レイヤーと依存の向き

```text
app（ページ・Route Handler）
 └─ components（React の表示・Pixi のキャンバス）
     └─ hooks（状態・操作の順序）
         ├─ services（localStorage・fetch・Canvas などの副作用）
         └─ domain（純粋関数。React・DOM・ブラウザ API に依存しない）
server（Route Handler から呼ぶサーバー専用の処理）── domain
config・types は全レイヤーから参照する
```

新しい規則（ツリーの組み替え・配置・検証など）は、まず `domain/` に純粋関数として書き、フックからはそれを呼ぶだけにします。依存してよい組み合わせの一覧は [overview.md の 2.2 節](../architecture/overview.md#22-レイヤー間依存関係図マトリックス) にあります。

### 2.2 画面の構成

1. `app/page.tsx` の `Home`（シェル）が `useMapLibrary` で、マップの一覧・現在のマップ・保存先のセッションを持ちます。
2. 現在のマップごとに `<MapEditor key={マップの id}:{storageMode}>` を描画します。切り替えると `MapEditor` が作り直されるため、編集履歴・表示状態・エディタ内の非同期処理の結果は前のマップから引き継ぎません。
3. `MapEditor` の中で、`useNodes` がノードの配列・配置モード・選択・編集履歴を持ち、`MapStage` が Pixi.js でキャンバスを描きます。ヘッダーやパネルなどは DOM（React）で、キャンバスの上に重ねます。

### 2.3 ノードを編集する流れ

1. ボタンやショートカット（`components/` と `use*Action`・`use*Shortcut` のフック）が、`useNodes` の操作（`addChildNode`・`reorderSibling`・`changeNodeIndent`・`insertParentNode` など）を呼びます。
2. 構造を変える操作は、`useNodeLayoutState` の `applyTreeChange(update)` を1回だけ呼びます。`update` は確定時点の最新のノード配列を受け取り、新しい配列か `null`（変更しない）を返します。関連線やグループも一緒に変える操作（枝の複製・貼り付け・統合・ノードだけの削除など）は、代わりに `applyStateChange(update)` を使い、マップの状態全体を受け取って返します。自動配置では、その後に `layoutNodeForest` で全体を並べ直します。
3. どちらも `commit` すると、編集履歴（`domain/history/mapHistory.ts`）に1操作として記録されます。1回のユーザー操作で2回呼ぶと、Undo が2回必要になってしまうので注意してください。
4. 新しいノードの ID は、`useNodes` が持つ採番器（`createNodeIdAllocator`）から、確定時点の配列を見て採番します。Undo で消えたノードの ID も再利用しません。

### 2.4 保存と読み込みの流れ

- ノードの配列は `MapDocument`（V3 の JSON）にして、`useMapStorageAutoSave` が自動保存します。`localStorage` を直接読み書きするのは `services/persistence/mapLibraryStorage.ts` だけです（例外は 4.5 節）。
- 読み込みは、`domain/persistence/mapDocumentDecoder.ts` の `parseMapDocumentJson` が `unknown` から検証して `Node[]` を作ります（V1・V2 は V3 へ移行）。インデックスは `domain/mapLibrary/mapIndex.ts` の `decodeMapIndex`、クリップボードは `domain/clipboard/subtreeClipboardCodec.ts` の `decodeSubtreeClipboard` が検証します。
- 保存は、マップの切り替えに使うセッション番号で照合します。切り替えの後に前のマップの保存待ちが届いても書き込みません。

### 2.5 イラスト生成の流れ

1. 右パネルや右クリックメニューから、`useIllustrationGeneration` が `services/illustration/illustrationClient.ts` の `requestIllustration` を呼び、`POST /api/illustrations` を送ります。
2. Route Handler（`app/api/illustrations/route.ts`）は、`server/illustration/handleIllustrationRequest.ts` に、環境変数と翻訳・画像生成の実装を渡すだけです。
3. `handleIllustrationRequest` は、本文の検証 → ラベルの検証 → 設定の確認 → 日本語なら翻訳（1回）→ 画像生成（NSFW の誤判定は最大3回まで試行）の順に処理し、失敗を HTTP ステータス（400・422・429・502・503）に変換します。
4. Cloudflare への呼び出しは `cloudflareRunModel.ts` に集約されています。応答の形は保証されないため、`unknown` のまま読んで分類します。
5. クライアントは受け取った画像を `illustrationThumbnail.ts` で 128px の JPEG に縮小してから、ノードに紐付けます。

---

## 3. テストの書き方

### 3.1 置き場所と名前

- テストは対象と同じディレクトリの `__tests__/` に、`<対象のファイル名>.test.ts(x)` で置きます（例: `domain/nodes/nodeTree.ts` → `domain/nodes/__tests__/nodeTree.test.ts`）。
- `describe` には対象の関数・フック名を、`it` には「条件 → 結果」を日本語で書きます（例: `it("success が false なら upstream-error", ...)`）。
- 入力だけが違うケースは `it.each` でまとめます。`%s` で表名を入れると、失敗したケースが分かりやすくなります。
- import はパスエイリアス `@/` を使います（`@/domain/nodes/nodeTree`）。
- テストは時間帯 Asia/Tokyo で動きます。テストファイルに `process.env.TZ` を書かないでください（効きません）。正本は `client/jest.globalSetup.ts` です。

### 3.2 レイヤーごとの書き方

| 対象 | 書き方 |
| :--- | :--- |
| `domain/` | 入力と出力だけを比べる単体テスト。入力の配列を変えていないことも確かめる。境界値（上限ちょうど・1つ超え・空）と、不正な入力（`null`・配列・文字列・数値・欠けた項目）を並べる |
| `services/` | `fetchImpl` などの注入口に `jest.fn()` を渡すか、`jest.spyOn(globalThis, "fetch")` で差し替える。`localStorage` の例外は `DOMException`（`QuotaExceededError`・`SecurityError`）で再現する |
| `server/` | ファイル先頭に `/** @jest-environment node */` を書く（jsdom には `Request`・`Response`・`fetch` が無いため）。Cloudflare への通信は `fetchImpl` か `IllustrationRouteDeps` で差し替え、本物には接続しない |
| `hooks/` | `@testing-library/react` の `renderHook` と `act`。非同期の結果は `waitFor` で待つ |
| `components/` | React Testing Library。キャンバスは下の 3.3 のハーネスを使う |
| `app/`（ページ） | `src/app/testing/` の補助で `Home` を本物の `MapEditor`・`MapStage`・`localStorage` まで通し、Pixi・ダウンロード・画像化だけを差し替える |

### 3.3 共通の補助

- `src/testing/createTestNode.ts`: 既定値を持つテスト用の `Node`。必要な項目だけ上書きする（`createTestNode({ id: 2, parentId: 1 })`）。
- `src/testing/createTestStorageSession.ts`: フックのテスト用の偽の保存セッション。
- `src/testing/mapLibraryTestStorage.ts`: ページのテスト用に、インデックスと本体を書き込む・読む補助と、書き込みの順序を記録する偽の `Storage`。
- `src/testing/jpegFixture.ts`: 寸法を指定した最小の JPEG と data URL。
- `src/components/map/pixi/testing/pixiTestHarness.ts`: 描画関数の単体テスト用の偽の Pixi。
- `src/components/map/testing/mapStageTestRuntime.tsx`: `MapStage` の結合テスト用のランタイム（`createMockPixiModule`・`renderReady`・`pointer` など）。

各補助の詳細は [testing.md の 5.2 節](../architecture/testing.md#52-テストハーネスと共通フィクスチャの階層設計) にあります。

### 3.4 失敗経路のテスト

正常系と同じだけ、失敗の経路もテストします。とくに次の5つは、このリポジトリで抜けやすい箇所です。

1. **例外と拒否された Promise**: `mockRejectedValue`・`mockImplementation(() => { throw ... })` で失敗させ、利用者向けの通知・状態の後片付け（処理中の表示の解除、Object URL の解放、二重実行の防止の解除）まで確かめる。
2. **形の違う外部入力**: JSON として正しくても形が違う値（`null`・配列・文字列・数値・項目の型違い）を入れる。例: `server/illustration/__tests__/cloudflareRunModel.test.ts`、`domain/mapLibrary/__tests__/mapIndex.test.ts`。
3. **アンマウント・切り替えの後に届いた結果**: 遅れて解決した Promise が、ダウンロードや通知、別のマップへの書き込みをしないこと。
4. **時間切れ**: `jest.useFakeTimers()` で進める。`afterEach` で `jest.useRealTimers()` に戻す。
5. **数値の失敗経路**: `checkedAdd` などの `checked*` が `null` を返す経路は、`calculateOutdentTranslation` や `placeNodeForest` などの公開関数から確かめる。`Number.MAX_VALUE` で溢れさせる、`2 ** 60` のような大きな座標で小さな加算を丸めで失わせるなど、手前の別の判定で止まらない入力を選ぶ。どの経路も同じ `null` を返すので、対象の分岐を一時的に壊してテストが落ちることも確かめる。例: `domain/nodes/__tests__/nodeIndentPlacement.test.ts`。

### 3.5 リファクタリングの前に

振る舞いを変えないリファクタリングでは、先に今の振る舞いを固定するテスト（特性テスト）を追加し、変更前のコードで通ることを確かめてから書き換えます。

---

## 4. よくある落とし穴

### 4.1 外部入力は `as` で型を付けない

`JSON.parse`・`response.json()`・`localStorage`・クリップボードから受け取った値は `unknown` として扱い、`as` でキャストしません。`domain/shared/unknownRecord.ts` の型ガードを使います。

```ts
import { isRecord, readProperty } from "@/domain/shared/unknownRecord";

const body: unknown = await response.json().catch(() => null);
if (!isRecord(body)) return INVALID;          // null・配列・プリミティブを除く
const image = readProperty(body, "image");    // unknown のまま取り出し、typeof で確かめる
if (typeof image !== "string") return INVALID;
```

### 4.2 コールバックの中で代入した変数は `null` に絞り込まれる

`applyTreeChange` の更新関数の中で結果を代入しても、TypeScript は呼び出し後もその変数を初期値の `null` 型と見なします。結果付きの構造変更では、この代入を `hooks/treeChangeOutcome.ts` の `applyTreeChangeWithOutcome` に任せます。更新関数の代わりに、候補と結果の組 `{ nodes, outcome }` を返す `compute` を渡します（`nodes` が `null` なら確定しません）。呼び出しでは `applyTreeChangeWithOutcome<ReorderSiblingResult>(applyTreeChange, compute)` のように型引数を明示します。省くと成功と失敗で `R` の推論がずれ、TS2345 になります。

それ以外でコールバックの中で代入するときも、`as` でキャストせず、受け取る関数の型引数で結果の型を明示します（`treeChangeOutcome.ts` の `settleTreeChangeOutcome<R>(applied, outcome)`）。

### 4.3 非 null アサーション（`!`）の代わりに

- 2つの `Map` を同じキーで同期させると、片方の `get` に `!` が必要になります。値を組にして1つの `Map` で持ちます（`mapVisibilityAnimator.ts`）。
- 一度だけ作る値は、`useRef` と `!` ではなく `useState(() => create())` で持ちます（`useNodes.ts` の採番器）。

### 4.4 Pixi.js は jsdom で初期化できない

WebGL・Canvas が無いため、テストでは `pixi.js` を `jest.mock` で差し替えます。`jest.mock` のファクトリは巻き上げられるので、外の変数を直接参照できません。`src/app/testing/pageModuleMocks.ts` のように、ファクトリの中で `jest.requireActual` を使って読み込みます。

### 4.5 `localStorage` は1か所からだけ触る

`window.localStorage` を直接読み書きするのは `services/persistence/mapLibraryStorage.ts` だけです。読み書きは例外（容量超過・プライベートモードの `SecurityError`）を投げ得るため、このモジュールは例外を外へ出さず、結果型で返します。新しい保存先が必要なときも、このモジュールに関数を足してください。ただし枝の移動のジャーナルの書き込みと復旧は、途中で継続する手順があるので `services/persistence/branchMoveTransaction.ts` も、移動の前の補正待ちのインデックスの読み取りは `services/persistence/mapBranchTransfer.ts` の `readBranchMoveIndex` も、追加復元のジャーナルの書き込みと復旧は `services/persistence/libraryRestoreTransaction.ts` も、ジャーナルが残っているかの読み取りは `services/persistence/pendingJournal.ts` も、失敗・中断した書き込みを原本へ戻すのは `services/persistence/journalRollback.ts` も、注入された storage を直接呼びます。これらの箇所は呼び出し元が注入する storage を使うので、ブラウザの `localStorage` を直接参照しません。

### 4.6 表示だけの状態を保存形式に入れない

枝の折りたたみ・検索・表示レベルの絞り込みは表示専用で、JSON・`localStorage`・編集履歴には入れません。保存形式（V3）を変える変更は、[data-model.md](../specifications/data-model.md) の移行の規則と合わせて設計が必要です。

### 4.7 非同期の結果は、開始時のマップと照合する

イラスト生成・JSON の読み込み・PNG の書き出しは、終わる前にマップが切り替わったり、コンポーネントがアンマウントされたりします。結果を使う前に、セッション番号・`AbortController`・アンマウントの印で、今も同じ対象かを確かめます。

### 4.8 キーボード操作と日本語入力

ショートカットは、IME の変換中（`event.isComposing`、または `keyCode === 229`）には反応させません。`Enter` の押し続け（`event.repeat`）で操作が何度も走らないようにも注意します（`components/layout/repeatedEnterClick.ts`）。

### 4.9 React Compiler と lint

`next.config.ts` で React Compiler（`reactCompiler: true`）を有効にしています。`useEffect` の中での `setState` などは `react-hooks` の lint ルールで指摘されます。ルールを無効にするときは、理由をコメントに書いてください。

### 4.10 `switch` の網羅性

結果の型（`ok: true | false` と `reason`）は `switch` で分け、`default` で `const unreachable: never = value;` を置いて、種類を足したときに型エラーで気付けるようにしています。この `default` はテストで到達できないため、カバレッジが 100% にならないのは想定どおりです。

### 4.11 `window` のハンドラから最新の値を読む

`window` にイベントを登録するフックは、登録をやり直さないよう、ハンドラから ref を通して最新の options を読みます。新しく書くときは `useLatestRef`（`hooks/useLatestRef.ts`）を使い、ハンドラが読む項目を落とさずに渡します（例: `components/map/useMapViewportShortcut.ts`）。`useLatestRef` の戻り値は `exhaustive-deps` が安定と判断しないので、effect の依存配列に ref を足してください。ref は常に同じオブジェクトなので、登録のやり直しは起きません。
