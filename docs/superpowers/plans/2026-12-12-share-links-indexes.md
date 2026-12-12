# share_links / share_revisions 索引定義 実装プラン

> **For agentic workers:** AGENTS.md に従い `superpowers:subagent-driven-development` でタスクごとに進める。タスクは順番に 1 つずつ、前タスクのレビュー完了後に次へ進む。インライン実行（`superpowers:executing-plans`）はユーザーが明示した場合のみ。

**Goal:** `share_links(token_hash)` の UNIQUE INDEX（探索加速かつ同一ハッシュ二重行を拒否する一意制約）と、`share_links(shared_map_id)`・`share_revisions(shared_map_id)` の INDEX（探索加速のみ）を文書の正本に定義し、共有用の**本番 D1** に存在することを確認 SQL で示せるようにする。アプリコードは変えない。

**Architecture:** マイグレーション機構は作らない。運用実行の正本は `docs/setup/share-setup.md` §4.5。設計書は決定の記録とし、SQL 文言を変える場合は設計 → §4.5 の順で両方を同一に保つ。§4 冒頭から同節への導線と §4.2（`share_links` 作り直し）の再喪失防止を書く。Phase 37 設計書 §5.1 には 3 索引の**名前と UNIQUE の有無を必ず本文で追記**する（参照のみは不可）。適用対象は共有用の本番 D1 に固定。ローカル `sqlite3` は文書 SQL の文法・UNIQUE 失敗パス・既存索引スキップ確認専用であり、本番証拠の代替にしない。

**設計書:** `docs/superpowers/specs/2026-12-12-share-links-indexes-design.md`

**Tech Stack:** Cloudflare D1（SQLite）、`docs/setup/share-setup.md`、ローカル `sqlite3`（文法確認専用）、任意で Wrangler（`npx wrangler d1 execute --remote`）。アプリの TypeScript / Jest は変更しない。

## Global Constraints

- AGENTS.md: サブエージェント駆動。タスク完了ごとに仕様適合レビューとコード／文書品質レビューを別サブエージェントで行う。指摘が無くなるまで次タスクへ進まない。
- **コミットはしない**（開発フローが後でまとめてコミットする）。新依存禁止。一括フォーマット禁止。
- アプリコード（`client/src/**`、`collab-worker/**`）を変更しない。クエリ・型・テスト期待を触らない。
- 秘密（`CF_SHARE_*`、API トークン、本番の行データ、平文トークン）をログ・コミット・設計／プラン以外の文書に出さない。確認結果に残してよいのは索引の `name` と `sql` だけ。
- **正本の指し先**: 運用実行の正本は `docs/setup/share-setup.md` の `### 4.5`。設計書は決定の記録。索引名・CREATE 文言を変える場合は設計書 → §4.5 の順で両方を同一に保つ。Task 3 の突き合わせ先も両方。証拠の照合先（スキップ／不一致／完了）は §4.5 の期待定義（下記の意味一致）に従う。
- **対象 D1 は共有用の本番 D1 に固定**。確認キーは `CF_SHARE_D1_DATABASE_ID`（ダッシュボードの Database ID と照合）。イラスト用・別用途の D1 には実行しない。ローカル `sqlite3` は文法確認専用で、本番適用・本番証拠の代替にしない。本番 D1 へ wrangler／ダッシュボードのどちらでも到達できない場合は 3 本とも作らずタスク未完了とし、ROADMAP の #116 完了行も書かない。
- **wrangler の名前と ID**: `d1 execute` の位置引数は Database **名**。実行前にダッシュボード（またはアカウントの D1 一覧）で **名前と `CF_SHARE_D1_DATABASE_ID` の対応**を確認してから名前で実行する。ID を名前スロットへ渡さない。公式に `--database-id`（または同等）が使える場合のみ ID 指定でよい。
- **UNIQUE は制約でもある**: `idx_share_links_token_hash` は読み取り加速に加え、同一 `token_hash` の二重行を拒否する一意制約。非 UNIQUE 2 本は読み取り加速のみ。
- **重複時は 3 本とも作らない**: 重複確認で 1 行でもあれば、UNIQUE も非 UNIQUE も実行しない。自動削除・自動統合はしない。
- **書き込み停止区間**: CREATE が必要なときのみ。重複確認の直前から、CREATE 完了および確認 SELECT まで。「作成中だけ」では足りない。存在確認で 3 行そろい意味一致なら 4.5.2〜4.5.3 をスキップし、書き込み停止も不要。
- **`sql` の一致判定（意味一致）**: スキップ・不一致停止・完了証拠は、D1 が返す `sql` と文書 CREATE の**文字完全一致を要求しない**（空白・改行の差は無視）。次をすべて満たせば一致とみなす。どれかが欠けたら不一致（DROP せず停止）:
  1. `idx_share_links_token_hash` — 表 `share_links`、列 `token_hash`、`sql` に `UNIQUE` を含む
  2. `idx_share_links_shared_map_id` — 表 `share_links`、列 `shared_map_id`、`sql` に `UNIQUE` を含まない
  3. `idx_share_revisions_shared_map_id` — 表 `share_revisions`、列 `shared_map_id`、`sql` に `UNIQUE` を含まない
- **カード完了の証拠**: 本番 D1 の確認 SELECT 結果（3 索引の `name` / `sql` のみ）を、実装タスクの完了報告と PR 本文に残す。ローカル sqlite3 の結果は証拠にしない。証拠が無い限り Task 5 で ROADMAP #116 完了行を追加しない。ROADMAP に「本番適用は未実施」という状態の記録を書くのはよい。完了行と取り違えない。
- **§4.2 級の退避・テーブル作り直し・Time Travel は範囲外**（INDEX 追加のみで行データを消さない）。既存の §4.2 手順そのものは実行しない。再喪失防止の追記だけが Task 2 の対象。§4.2 で消えるのは `share_links` 上の索引のみ（`idx_share_revisions_shared_map_id` は消えない）。
- TDD の代替: アプリの Jest は必須としない。代わりに (1) 文書の SQL をローカル `sqlite3 :memory:` で文法・UNIQUE 失敗・既存索引再 CREATE 失敗／スキップを確認、(2) 本番 D1 の手順チェックリスト完了、を各該当タスクの完了条件にする。
- 最終タスクで `cd client && npm run verify` を通す。ROADMAP #116 完了行は Task 4 の本番証拠がある場合のみ追加する。
- 索引名と SQL は次で固定する（改名しない・`IF NOT EXISTS` は付けない）。変更時は設計書と §4.5 の両方を同一に保つ:

```sql
CREATE UNIQUE INDEX idx_share_links_token_hash
  ON share_links (token_hash);
CREATE INDEX idx_share_links_shared_map_id
  ON share_links (shared_map_id);
CREATE INDEX idx_share_revisions_shared_map_id
  ON share_revisions (shared_map_id);
```

- UNIQUE 作成前の重複確認（0 行必須。1 行でもあれば 3 本とも作らない）:

```sql
SELECT token_hash, COUNT(*) AS c
FROM share_links
GROUP BY token_hash
HAVING c > 1;
```

- 存在／適用後の確認:

```sql
SELECT name, sql
FROM sqlite_master
WHERE type = 'index'
  AND name IN (
    'idx_share_links_token_hash',
    'idx_share_links_shared_map_id',
    'idx_share_revisions_shared_map_id'
  )
ORDER BY name;
```

- 同名索引が既にあり意味一致すればスキップ。意味不一致なら DROP せずタスクを止めて報告する。黙って上書きしない。

---

### Task 1: Phase 37 設計書 §5.1 に 3 索引の名前と UNIQUE 有無を追記する

**Files:**

- Modify: `docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md`（§5.1）
- Read: `docs/superpowers/specs/2026-12-12-share-links-indexes-design.md`

**Interfaces:**

- Produces（§5.1 本文に必須。参照のみは不可）:
  - `idx_share_links_token_hash` — **UNIQUE** on `share_links(token_hash)`（探索加速かつ一意制約）
  - `idx_share_links_shared_map_id` — 非 UNIQUE on `share_links(shared_map_id)`（探索加速のみ）
  - `idx_share_revisions_shared_map_id` — 非 UNIQUE on `share_revisions(shared_map_id)`（探索加速のみ）
  - 詳細手順の参照先（付記可）: `docs/setup/share-setup.md`（Task 2 で追加する節）と `docs/superpowers/specs/2026-12-12-share-links-indexes-design.md`

**手順**

- [x] **Step 1: 現状の §5.1 を読む**

`docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md` の「### 5.1 D1 テーブル（論理）」直下の表と、その直後の箇条書きを確認する。索引の記述がまだ無いことを確かめる。

- [x] **Step 2: 索引名が §5.1 に無いことを確認する（RED 相当）**

```bash
rg -n "idx_share_links_token_hash|idx_share_links_shared_map_id|idx_share_revisions_shared_map_id" docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md
```

Expected: マッチなし。

- [x] **Step 3: §5.1 に次を追記する**

表の直後（`current_revision_id` の箇条書きの前か直後）に、次のブロックを足す。文言はこれと同等でよいが、**3 つの索引名と UNIQUE の有無は必ず本文に書く**（「詳細は share-setup を見よ」だけの参照は不可）。

```markdown
- **索引（#116）**:
  - `idx_share_links_token_hash` — `share_links(token_hash)` の **UNIQUE**（探索加速かつ同一ハッシュ二重行を拒否する一意制約）
  - `idx_share_links_shared_map_id` — `share_links(shared_map_id)`（非 UNIQUE・探索加速のみ）
  - `idx_share_revisions_shared_map_id` — `share_revisions(shared_map_id)`（非 UNIQUE・探索加速のみ）
  - 適用 SQL と既存／新規 D1 への手順は `docs/setup/share-setup.md` と `docs/superpowers/specs/2026-12-12-share-links-indexes-design.md`。
```

- [x] **Step 4: GREEN 相当の確認**

```bash
rg -n "idx_share_links_token_hash|idx_share_links_shared_map_id|idx_share_revisions_shared_map_id|UNIQUE|非 UNIQUE" docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md
```

Expected: §5.1 付近に 3 名がすべて出る。`UNIQUE` は `token_hash` 側にだけ付き、他 2 本は非 UNIQUE と読める。

**完了条件:** §5.1 本文に 3 索引名と UNIQUE の有無があり、詳細手順への参照は付記に留まる。アプリファイルの差分が無い。

---

### Task 2: share-setup.md に索引節・§4 導線・§4.2 再喪失防止を足す

**Files:**

- Modify: `docs/setup/share-setup.md`
  - §4 冒頭（Phase 37 テーブル用意の直後）へ索引節への導線 1 文
  - §4.2（`share_links` 作り直し）へ `share_links` 上 2 索引の控え／再作成と、作り直し後の ### 4.5 再実行（再喪失防止）
  - 新節 `### 4.5 既存／新規 D1 への索引追加（#116）`（§4.4 の直後、§5 の前）— **運用実行の正本**
- Read: `docs/superpowers/specs/2026-12-12-share-links-indexes-design.md`
- Read: `docs/setup/share-setup.md` の §4 冒頭・§4.1・§4.2（体裁の手本）

**Interfaces:**

- Consumes: Task 1 で固定した 3 索引名と UNIQUE 有無
- Produces:
  - §4 冒頭から 4.5 への導線
  - §4.2 への再喪失防止（`share_links` の 2 索引＋作り直し後の 4.5 再実行）
  - `### 4.5` 節（運用正本: 存在確認 →［必要なら］重複確認 → CREATE → 確認 SELECT、早期終了分岐、停止区間、本番 D1 固定、wrangler / ダッシュボード）

**手順**

- [x] **Step 1: §4 冒頭に導線を足す**

`## 4. Cloudflare D1 / R2` の箇条 4（Phase 37 テーブル用意）の直後に、次と同等の 1 文を足す。

```markdown
   - テーブル用意の直後に、`### 4.5 既存／新規 D1 への索引追加（#116）` の SQL も実行する（`token_hash` UNIQUE と `shared_map_id` 索引。新規環境でも必須）。
```

- [x] **Step 2: §4.2 に再喪失防止を足す**

§4.2 の手順 3（INDEX 控え）または手順 7（INDEX 作り直し）付近に、次と同等の文を足す。§4.2 級のエクスポート／作り直し／Time Travel 自体は今回実行しない（範囲外）。文書上の再喪失防止だけが対象。

```markdown
`share_links` の作り直しで消えるのは `share_links` 上の INDEX だけである。手順 3 で控える／手順 7 で作り直す対象に、`idx_share_links_token_hash`（UNIQUE）と `idx_share_links_shared_map_id` を含める。`idx_share_revisions_shared_map_id` は §4.2 では消えない。控えに無い場合や作り直し後は、`### 4.5` を再実行して 3 本の存在を確認する（revisions 側も 4.5 で揃える）。
```

- [x] **Step 3: `### 4.5` 節を §4.4 と `## 5.` の間に追記する（運用実行の正本。SQL 本文と索引名は設計と同一に保つ）**

見出しと導入（§4.1 と同じ注意のトーン）:

- 見出し: `### 4.5 既存／新規 D1 への索引追加（#116）`
- 導入文: トークン解決（`share_links.token_hash`）とマップ単位のリンク／リビジョン参照（`shared_map_id`）向けの索引。`idx_share_links_token_hash` は探索加速に加え同一ハッシュ二重行を拒否する一意制約。他 2 本は探索加速のみ。マイグレーション機構は無いので共有用の**本番 D1**へ手動実行（Phase 38 コメント表と同じ運用）。
- 箇条:
  1. 実行前に共有用の本番 D1 であることを、`CF_SHARE_D1_DATABASE_ID` とダッシュボードの Database ID の照合で確認する。イラスト用・別用途には実行しない。
  2. 既存テーブル定義は変更しない。FOREIGN KEY は付けない。`IF NOT EXISTS` は付けない。同名がある索引は作り直さない・DROP しない。
  3. **書き込み停止区間**: CREATE が必要なときのみ。重複確認（4.5.2）の直前から、CREATE 完了および確認 SELECT（4.5.4）まで。共有の開始・更新・リンク発行／失効／再発行・共有解除を止める。「作成中だけ」では足りない。4.5.1 で 3 行そろい意味一致なら停止不要。
  4. 重複確認で 1 行でもあれば **3 本とも作らない**（非 UNIQUE も進めない）。自動削除しない。
  5. 新規に Phase 37 テーブルを作った環境でも、§4 のテーブル用意の直後に同じ SQL を実行する。

`#### 4.5.1 既存索引の有無` — 次の SQL と、結果の解釈:

```sql
SELECT name, sql
FROM sqlite_master
WHERE type = 'index'
  AND name IN (
    'idx_share_links_token_hash',
    'idx_share_links_shared_map_id',
    'idx_share_revisions_shared_map_id'
  )
ORDER BY name;
```

解釈（Task 4 と同じ分岐。判定の順序は §4.5.1 に従い、「同名だが意味不一致」を最優先で先に判定する）:

- **3 行かつ意味一致**（Global Constraints の表・列・UNIQUE 有無）→ 作成不要。4.5.2〜4.5.3 をスキップし、書き込み停止も不要。4.5.4（再確認）または証拠記録へ進む。
- **0〜2 行**（不足分のみ後で作成）→ 4.5.2 へ。
- **同名だが意味不一致**（1 本でもあれば、行数に関係なくこれを優先）→ DROP せず停止。3 本とも触らない。

`#### 4.5.2 UNIQUE 前の重複確認` — 次の SQL。**0 行必須**。1 行でもあれば **3 本とも作らない**（4.5.1 で作成スキップした場合は実行しない）:

```sql
SELECT token_hash, COUNT(*) AS c
FROM share_links
GROUP BY token_hash
HAVING c > 1;
```

`#### 4.5.3 索引の作成` — 未作成の索引だけ実行（4.5.2 が 0 行のときのみ）:

```sql
CREATE UNIQUE INDEX idx_share_links_token_hash
  ON share_links (token_hash);
CREATE INDEX idx_share_links_shared_map_id
  ON share_links (shared_map_id);
CREATE INDEX idx_share_revisions_shared_map_id
  ON share_revisions (shared_map_id);
```

`#### 4.5.4 適用後の確認` — 4.5.1 と同じ SELECT を再実行し、3 行かつ意味一致（`idx_share_links_token_hash` の `sql` に `UNIQUE`・他 2 つは非 UNIQUE・表と列が正）であることを書く。文字完全一致は要求しない。この結果（`name` / `sql` のみ）がカード完了の証拠になる。

`#### 4.5.5 実行手段`

1. **優先:** Wrangler でリモートの共有用本番 D1 に実行できる場合。先にダッシュボード等で **Database 名と `CF_SHARE_D1_DATABASE_ID` の対応**を確認する。位置引数には名前を渡す（ID を名前スロットへ渡さない）。公式に `--database-id`（または同等）が使える場合のみ ID 指定でよい。例（`<DATABASE_NAME>` は対応確認済みの名前。秘密をコマンド履歴に残さない）:

```bash
npx wrangler d1 execute <DATABASE_NAME> --remote --command "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND name IN ('idx_share_links_token_hash', 'idx_share_links_shared_map_id', 'idx_share_revisions_shared_map_id') ORDER BY name;"
```

CREATE も `--command` で 1 文ずつ。`collab-worker/wrangler.toml` は共有 D1 のバインディング正本ではない。共有 D1 用設定が無いときはダッシュボードを使う。

2. **代替:** Cloudflare ダッシュボードの D1 コンソールで実行する。開いている DB の ID が `CF_SHARE_D1_DATABASE_ID` と一致することを先に確かめる。分岐は 4.5.1 と同じ: **3 行・意味一致なら 4.5.2〜4.5.3 をスキップ**（書き込み停止も不要）し 4.5.4 へ。不足があるときだけ 4.5.1 → 4.5.2 → 4.5.3 → 4.5.4。

3. wrangler もダッシュボードも使えない（認証・権限・到達不能）場合は 3 本とも作らず停止し、未完了として報告する。

節の体裁は既存の `### 4.1`（見出し・注意箇条・SQL フェンス）に揃える。

- [x] **Step 4: 文書内の自己確認**

```bash
rg -n "idx_share_links_token_hash|4\\.5|既存／新規 D1 への索引|重複確認の直前|3 本とも|4\\.2|意味一致|スキップ" docs/setup/share-setup.md
```

Expected: §4 導線、§4.2 の再喪失防止（`share_links` の 2 索引＋4.5 再実行）、新節と 3 索引名、重複時は 3 本とも作らない旨、停止区間、3 行・意味一致時の早期終了、本番 D1 固定（ID 照合）、wrangler 名↔ID、到達不能時の停止、がある。

**完了条件:** `share-setup.md` に #116 の索引節・§4 導線・§4.2 再喪失防止があり、カード完了条件の「share-setup.md に索引定義がある」を満たす。アプリ差分なし。§4.2 級の退避作業は実行していない。

---

### Task 3: 文書の SQL をローカル sqlite3 で文法確認する（本番証拠の代替ではない）

**Files:**

- Read only: `docs/setup/share-setup.md`（Task 2 で追加した SQL）と設計書のテスト方針
- 変更するアプリ／永続ファイル: なし（検証はシェルのみ。結果は完了報告に書くが、カード証拠には使わない）

**Interfaces:**

- Consumes: Task 2 の CREATE 3 本と重複確認の意味。設計書テスト方針は「重複ありセッション」と「重複なしセッション」の 2 本立て（直列で UNIQUE 作成後に重複 INSERT→再 CREATE する手順は踏まない。UNIQUE 作成後は INSERT が先に失敗するため）。
- Produces: 文法確認ログ（UNIQUE 失敗／3 本成功／再 CREATE 失敗＝スキップ根拠）。リポジトリにテストファイルは追加しない。**本番 D1 への適用証拠の代替にしない。**

**手順**

- [x] **Step 1: RED — 重複ありセッションで UNIQUE が失敗することを示す**

設計のテスト方針と同じく、**別セッション**で重複を先に入れてから UNIQUE を張る（GREEN 後に同じ DB へ重複 INSERT する直列手順は使わない）。

```bash
sqlite3 :memory: <<'SQL'
CREATE TABLE share_links (
  id TEXT PRIMARY KEY,
  shared_map_id TEXT NOT NULL,
  token_hash TEXT NOT NULL
);
CREATE TABLE share_revisions (
  id TEXT PRIMARY KEY,
  shared_map_id TEXT NOT NULL
);
INSERT INTO share_links (id, shared_map_id, token_hash) VALUES ('a', 'm1', 'same');
INSERT INTO share_links (id, shared_map_id, token_hash) VALUES ('b', 'm1', 'same');
SELECT token_hash, COUNT(*) AS c FROM share_links GROUP BY token_hash HAVING c > 1;
CREATE UNIQUE INDEX idx_share_links_token_hash ON share_links (token_hash);
SQL
```

Expected: 重複 SELECT が 1 行以上を返し、`CREATE UNIQUE INDEX` がエラーで終わる（exit code 非 0）。本番で重複があれば 3 本とも作らない判断の根拠になる。

- [x] **Step 2: GREEN — 重複なしセッションで 3 索引が作れる**

```bash
sqlite3 :memory: <<'SQL'
CREATE TABLE share_links (
  id TEXT PRIMARY KEY,
  shared_map_id TEXT NOT NULL,
  token_hash TEXT NOT NULL
);
CREATE TABLE share_revisions (
  id TEXT PRIMARY KEY,
  shared_map_id TEXT NOT NULL
);
INSERT INTO share_links (id, shared_map_id, token_hash) VALUES ('a', 'm1', 'h1');
INSERT INTO share_links (id, shared_map_id, token_hash) VALUES ('b', 'm2', 'h2');
INSERT INTO share_revisions (id, shared_map_id) VALUES ('r1', 'm1');
SELECT token_hash, COUNT(*) AS c FROM share_links GROUP BY token_hash HAVING c > 1;
CREATE UNIQUE INDEX idx_share_links_token_hash ON share_links (token_hash);
CREATE INDEX idx_share_links_shared_map_id ON share_links (shared_map_id);
CREATE INDEX idx_share_revisions_shared_map_id ON share_revisions (shared_map_id);
SELECT name, sql FROM sqlite_master
WHERE type = 'index'
  AND name IN (
    'idx_share_links_token_hash',
    'idx_share_links_shared_map_id',
    'idx_share_revisions_shared_map_id'
  )
ORDER BY name;
SQL
```

Expected: 重複 SELECT は 0 行。3 索引が作成され、確認 SELECT が 3 行。意味一致（`idx_share_links_token_hash` の sql に `UNIQUE`、他は非 UNIQUE）。exit code 0。

- [x] **Step 3: 既存索引への再 CREATE 失敗とスキップ判断を固定する**

GREEN と同じ初期化のあと、CREATE 3 本を一度成功させ、続けて同じ CREATE を再実行して失敗することを示す（塊を流すと既存索引で失敗する／先に存在確認すればスキップ、の根拠）。

```bash
sqlite3 :memory: <<'SQL'
CREATE TABLE share_links (
  id TEXT PRIMARY KEY,
  shared_map_id TEXT NOT NULL,
  token_hash TEXT NOT NULL
);
CREATE TABLE share_revisions (
  id TEXT PRIMARY KEY,
  shared_map_id TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_share_links_token_hash ON share_links (token_hash);
CREATE INDEX idx_share_links_shared_map_id ON share_links (shared_map_id);
CREATE INDEX idx_share_revisions_shared_map_id ON share_revisions (shared_map_id);
SELECT name, sql FROM sqlite_master
WHERE type = 'index'
  AND name IN (
    'idx_share_links_token_hash',
    'idx_share_links_shared_map_id',
    'idx_share_revisions_shared_map_id'
  )
ORDER BY name;
CREATE UNIQUE INDEX idx_share_links_token_hash ON share_links (token_hash);
SQL
```

Expected: 最初の確認 SELECT は 3 行・意味一致 → 作成不要と判断できる。2 回目の `CREATE UNIQUE INDEX` はエラー（exit code 非 0）。これが「存在確認で揃っていれば CREATE をスキップする」手順のローカル再現。

- [x] **Step 4: 設計書と share-setup.md の SQL を両方突き合わせる**

CREATE 3 文・重複確認・`sqlite_master` SELECT が、設計書と §4.5 と上で通した文と、索引名・列名・UNIQUE 有無で一致することを確認する。食い違いがあれば **設計書 → §4.5 の順**で両方を直し、Step 1–3 を再実行する。

**完了条件:** RED（重複で UNIQUE 失敗）・GREEN（3 索引作成＋確認 SELECT）・再 CREATE 失敗（スキップ根拠）をローカルで再現でき、設計と §4.5 の SQL と一致する。完了報告に結果要約を書く。**このログをカード完了の証拠にしない**（証拠は Task 4 の本番 D1 確認 SELECT）。

---

### Task 4: 共有用の本番 D1 へ適用し、存在を確認する

**Files:**

- Read: `docs/setup/share-setup.md` §4.5（Task 2・運用正本）
- 変更するリポジトリファイル: なし（リモートの本番 D1 のみ）

**Interfaces:**

- Consumes: §4.5 の手順と Global Constraints の意味一致判定
- Produces: カード完了の証拠 — 本番 D1 の確認 SELECT 結果（索引 `name` / `sql` の 3 行）。行データや秘密は含めない。この結果を**実装タスクの完了報告と PR 本文**に残す。到達不能・重複・意味不一致で停止した場合は証拠なし（Task 5 は #116 完了行を書かない）。

**手順**

- [ ] **Step 1: 対象を共有用の本番 D1 に固定する**

確認キーは `CF_SHARE_D1_DATABASE_ID`。オペレータの環境（`client/.env.local` は読んでも値を報告・コミットしない）またはダッシュボードから ID を取り、ダッシュボード上の共有用本番 D1 の ID と照合する。イラスト用・別プロジェクト・ローカル sqlite3 ではないことを確かめる。wrangler を使う場合は、同じ照合のうえで対応する Database **名**も控える（ID を名前スロットへ渡さない）。

- [ ] **Step 2: 実行手段を選ぶ（到達不能ならここで停止）**

1. Database 名と `CF_SHARE_D1_DATABASE_ID` の対応を確認したうえで、`npx wrangler d1 execute <DATABASE_NAME> ... --remote` が共有用本番 D1 に対して通るか試す（バインディングが無い・認証が無い・名前が不明なら失敗してよい）。公式に `--database-id` が使える場合は ID 指定でもよい。
2. 通らなければ Cloudflare ダッシュボードの D1 コンソールを使う（開いている DB の ID が `CF_SHARE_D1_DATABASE_ID` と一致すること）。
3. **wrangler もダッシュボードも使えない**（認証・権限・到達不能）→ **ここで停止して未完了報告**。3 本とも作らない。Task 5 で ROADMAP #116 完了行を書かせない。
4. 選んだ手段を完了報告に 1 行で書く（コマンド全文にトークンを含めない）。

- [ ] **Step 3: §4.5.1 存在確認**

確認 SELECT を実行する。判定は Global Constraints の**意味一致**（文字完全一致は要求しない）。**判定の順序:** 先に「同名だが意味不一致」を調べ、1 本でもあれば行数に関係なく最優先で停止する。無いときだけ下の 2 分岐に進む（正本は share-setup.md §4.5.1）。

- 3 行かつ意味一致 → Step 7 へ（作成スキップ。4.5.2〜4.5.3 なし。停止区間は不要）。
- 0〜2 行（不足分のみ後で作成）→ Step 4 へ。
- 同名だが意味不一致（最優先。行数に関係なく）→ **ここで停止して報告**（DROP しない。3 本とも触らない）。

- [ ] **Step 4: 書き込み停止を開始し、§4.5.2 重複確認を実行する**

停止区間の開始は**重複確認の直前**。共有の開始・更新・リンク発行／失効／再発行・共有解除を止める。

重複 SELECT を実行する。0 行でなければ **ここで停止して報告**（UNIQUE も非 UNIQUE も作らない。3 本とも作らない）。

- [ ] **Step 5: 不足分だけ CREATE**

未作成の索引だけ、§4.5 正本の CREATE 文を 1 文ずつ実行する。エラーなら、成功した分を報告したうえで、share-setup.md §4.5.3 に従い 4.5.1 からやり直す（作成済みの索引は意味一致ならそのまま残し、DROP INDEX はしない）。やり直しが終わるまで書き込み停止を解除しない。重複が後から発覚した場合も残りを強行しない。

- [ ] **Step 6: §4.5.4 確認 SELECT（停止区間の終端）**

確認 SELECT で 3 行かつ意味一致を満たすことを記録する。確認 SELECT 完了までが停止区間。解除は、確認 SELECT で 3 行かつ意味一致を確かめた後、または索引を 1 本も作らずに中止した場合に限る（正本は share-setup.md §4.5 の「止めきれなかった場合」「中止したときの解除」。途中失敗のやり直し中は解除しない）。

- [ ] **Step 7: 証拠を完了報告用に残す**

確認 SELECT の 3 行（`name` / `sql` のみ）を完了報告に書く。同じ内容を後続の PR 本文にも載せる前提で控える。ローカル sqlite3 の出力は証拠にしない。

**完了条件:** 共有用の**本番 D1** で確認 SELECT が 3 索引を返し意味一致する。停止条件（到達不能・重複・意味不一致）に当たった場合は、3 本とも作らず（または未作成分を進めず）報告し、このタスクは未完了のままレビューに回す（証拠なし → Task 5 は #116 完了行を追加しない）。証拠がある場合のみ完了報告と PR 本文用に控える。

---

### Task 5: ROADMAP 更新と verify

**Files:**

- Modify: `ROADMAP.md`（「現在地」に #116 の行、「最終更新」の日付）— **Task 4 の本番証拠がある場合のみ #116 完了行を追加**
- Read: `docs/setup/share-setup.md`、`docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md`（参照の整合）

**Interfaces:**

- Consumes:
  - Task 1: Phase 37 §5.1 の 3 索引名と UNIQUE 有無
  - Task 2〜3: share-setup 定義・ローカル文法確認
  - Task 4: 本番 D1 適用手段、確認 SELECT の `name` / `sql` 3 行（無い場合は #116 完了行を書かない）
- Produces: Task 4 証拠があるときだけ ROADMAP の #116 完了行。PR 本文に載せる証拠文言の下書き（Task 4 の 3 行）を完了報告に含める。証拠が無いときは verify のみ／または Task 5 自体を未完了とする。

**手順**

- [ ] **Step 0: Task 4 証拠の有無をゲートする**

Task 4 の完了報告に本番 D1 確認 SELECT の 3 行（`name` / `sql`）があるか確認する。**無い場合**（到達不能・重複・意味不一致で Task 4 未完了）は Step 1 を実行せず、#116 完了行を追加しない。Step 3 の verify は文書差分の健全性確認として実行してよいが、Task 5 のカード完了条件は満たさない（未完了報告）。

- [ ] **Step 1: 「現在地」に #116 の行を足す（Task 4 証拠がある場合のみ）**

`ROADMAP.md` の #115 の行の直後に、次と同等の 1 箇条を追加する（日付・確認結果は Task 4 の事実に合わせる）。

```markdown
- #116（share_links / share_revisions の索引）が完了（ロードマップ外・かんばん #116）。`idx_share_links_token_hash`（`token_hash` UNIQUE・一意制約）、`idx_share_links_shared_map_id`、`idx_share_revisions_shared_map_id` を `docs/setup/share-setup.md` に定義し、共有用の本番 D1 へ適用して `sqlite_master` で存在を確認した。Phase 37 設計書 §5.1 に 3 索引名と UNIQUE の有無を追記。アプリのクエリは変更していない。client の `npm run verify` で確認済み。rows read / レイテンシの本番実測は未実施。
```

- [ ] **Step 2: 「最終更新」を実装日にする**

ファイル先頭の `最終更新:` を実装完了日（例: `2026-12-12`）にする。すでに同じ日付なら日付の変更は不要。Step 0 でゲートした場合は、完了行を足していない旨を報告し、最終更新の完了扱いもしない（または日付だけ触らない）。

- [ ] **Step 3: verify**

```bash
cd client && npm run verify
```

Expected: 成功（exit code 0）。

- [ ] **Step 4: 差分の最終確認と証拠の完了報告**

```bash
git status --short
git diff --stat
```

Expected: 変更は文書（`share-setup.md`、phase37 設計書、本設計／プランが未追跡ならそれ、証拠がある場合の `ROADMAP.md`）のみ。`client/src/**` に差分が無い。**コミットしない。**

完了報告に次を含める（カード完了時）。

1. Task 4 の本番 D1 確認 SELECT 3 行（`name` / `sql` のみ）— これがカード証拠。PR 本文にも同じ 3 行を載せる。
2. Task 1 の §5.1 追記済みであること。
3. ローカル sqlite3 は文法確認のみ実施したこと（証拠代替ではないこと）。
4. 重複時は 3 本とも作らなかった／作る必要が無かった事実。
5. 停止区間を重複確認直前〜確認 SELECT まで守ったこと（作成スキップ時は停止不要だった旨）。

**完了条件:** Task 4 の本番証拠があり、ROADMAP に #116 があり、`npm run verify` 成功、アプリコード差分なし、カード完了条件（share-setup 定義＋**本番 D1** で存在確認＋証拠を完了報告／PR 本文用に残す＋§5.1 追記）を満たす。Task 4 証拠が無い場合は #116 完了行を書かず、本タスクは未完了。

---

## 実行について

実装は AGENTS.md のとおり **サブエージェント駆動**（タスクごとに実装サブエージェント → 二段階レビュー）で進める。コミット・PR・マージはこのプランの範囲外（ユーザーまたは開発フローの指示があるまで行わない）。PR を作る段階では Task 4 の本番 D1 確認 SELECT（`name` / `sql` のみ）を PR 本文に載せる。
