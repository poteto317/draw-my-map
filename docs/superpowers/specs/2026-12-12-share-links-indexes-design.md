# share_links / share_revisions の索引定義（設計）

- かんばん: #116「パフォーマンス[中] share_links.token_hash と shared_map_id の索引を定義する」
- 作成日: 2026-12-12

## 背景と現状

- Phase 37 の論理スキーマ正本は `docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md` の §5.1。リポジトリに Phase 37 の `CREATE TABLE` 正本は無く、運用は `docs/setup/share-setup.md` で D1 コンソール（または同等の手動 SQL）へ実行する前提（マイグレーション機構なし）。
- `shared_maps` の `(owner_user_id, local_map_id)` UNIQUE は文書化済み。一方 `share_links.token_hash`・`share_links.shared_map_id`・`share_revisions.shared_map_id` の INDEX 定義はリポジトリに無い。
- アプリの `client/src/server/share/shareStore.ts` は次の条件で引く（クエリ文字列は変更しない）。
  - `share_links.token_hash = ?`（閲覧・コメント・通知のトークン経路。JOIN 含む）
  - `share_links.shared_map_id = ?`（リンク一覧・マップ単位の失効・削除）
  - `share_revisions.shared_map_id = ?`（リビジョン一覧・マップ単位の削除）
- 再公開で `share_revisions` が増え、リンク再発行で `share_links` も増える。索引が無いと行数に比例して走査し、D1 の rows read（遅延と課金）が増える。
- コメント／通知／共同編集テーブルにはすでに名前付き INDEX がある（例: `idx_share_comments_map`）。今回は同じ命名・同じ手動適用の流儀に揃える。
- 本番 D1 に手作業で同名索引があるかは未確認。適用前に `sqlite_master` で存在確認する。

## 決めたこと（推奨採用）

1. **索引を 3 本、名前を明示して定義する**（SQLite / D1）。

   | 索引名 | 定義 | 目的 |
   | --- | --- | --- |
   | `idx_share_links_token_hash` | `CREATE UNIQUE INDEX ... ON share_links (token_hash)` | トークン解決の探索を加速し、**同一ハッシュの二重行を拒否する一意制約**でもある |
   | `idx_share_links_shared_map_id` | `CREATE INDEX ... ON share_links (shared_map_id)` | マップ単位のリンク一覧・失効・削除の探索を加速する |
   | `idx_share_revisions_shared_map_id` | `CREATE INDEX ... ON share_revisions (shared_map_id)` | マップ単位のリビジョン一覧・削除の探索を加速する |

   アプリのクエリは変えない。非 UNIQUE 2 本は読み取りの加速のみ。UNIQUE 1 本は読み取り加速に加え、重複 `token_hash` の INSERT／再作成が失敗しうる（意図した制約）。

2. **UNIQUE 作成前に重複 `token_hash` を確認する**。重複が 1 件でもあれば UNIQUE INDEX は失敗する。確認 SQL で 0 行であることを必須条件とする。重複がある場合は **3 本とも作成しない**（非 UNIQUE も進めない）。自動削除・自動統合はしない。

3. **`docs/setup/share-setup.md` に索引追加節を足す**。Phase 38 コメント表（§4.1）と同じく、マイグレーション無し・手動 SQL・実行前に共有用 D1 を確かめる。**新規環境**は §4 の Phase 37 テーブル用意の直後に同節の SQL を実行する（§4 冒頭から索引節への導線を書く）。既存環境も同じ節で追加する。

4. **Phase 37 設計書 §5.1 に、3 索引の名前と UNIQUE の有無を必ず追記する**（参照のみは不可）。詳細手順への参照は付記してよい。

5. **本番適用**: 対象は共有用の**本番 D1**に固定する。確認キーは `CF_SHARE_D1_DATABASE_ID`（ダッシュボードの Database ID と照合）。`wrangler d1 execute`（リモート）が使えるなら優先する。位置引数は Database **名**なので、実行前に名前と ID の対応を確認する（ID を名前スロットへ渡さない。公式に `--database-id` 等が使える場合のみ ID 指定でよい）。共有 D1 用の `wrangler.toml` バインディングはリポジトリに無いため、使えない／ダッシュボードを選ぶ場合は Cloudflare ダッシュボードの D1 コンソールで同 SQL を実行する（開いている DB の ID が `CF_SHARE_D1_DATABASE_ID` と一致すること）。wrangler もダッシュボードも到達できない場合は 3 本とも作らず未完了とする。適用後は `sqlite_master` の確認 SQL で 3 索引の `name` と `sql` を記録できること。

6. **アプリコードは変更しない**。`shareStore` の WHERE／JOIN はそのまま。

7. **テストと証拠の置き場**
   - (a) 文書の CREATE／確認 SQL をローカル `sqlite3`（メモリ DB）で文法・UNIQUE 失敗パスまで通す（本番適用の代替ではない）。
   - (b) **カード完了の証拠**は本番 D1 への確認 SELECT 結果（`name` / `sql` のみ）を、実装タスクの完了報告と PR 本文に残す（秘密・行データは残さない）。
   - 文書変更のみでも `cd client && npm run verify` は通す。クライアントの Jest 新規は必須としない。

8. **却下した案**
   - 複合索引だけにする（例: `(token_hash, revoked_at)`）: 現行クエリは `token_hash` 単列一致が主で、UNIQUE の一意性保証も単列が必要。追加の複合は YAGNI。
   - `IF NOT EXISTS` を付ける: 既存の `share-setup.md` の INDEX は付けていない。存在確認 SQL を先に走らせ、無ければ作成する手順にする。
   - アプリ側でマイグレーションランナーを新設する: カード範囲外。既存運用（手動 SQL）に合わせる。
   - 重複 `token_hash` の自動解消: データ破壊のリスクがあるので対象外。見つかったら手作業で調査する。
   - §4.2 級のエクスポート／テーブル作り直し／Time Travel: 今回は INDEX 追加のみで行データを消さないため範囲外。

## 要件

1. **索引定義の正本（`share-setup.md`）**
   - 次の順で載せる。**塊をそのまま流して既存索引で失敗しないよう**、存在確認 →（未作成のみ）CREATE の順と注意を併記する。

   ```sql
   -- 1) 存在確認（すでに 3 行そろい、表・列・UNIQUE 有無が意味一致すれば作成は不要。
   --    空白・改行の文字完全一致は要求しない。一致なら重複確認・CREATE をスキップし書き込み停止も不要）
   SELECT name, sql
   FROM sqlite_master
   WHERE type = 'index'
     AND name IN (
       'idx_share_links_token_hash',
       'idx_share_links_shared_map_id',
       'idx_share_revisions_shared_map_id'
     )
   ORDER BY name;

   -- 2) UNIQUE 前の重複確認（0 行であること。1 行でもあれば 3 本とも作らない）
   SELECT token_hash, COUNT(*) AS c
   FROM share_links
   GROUP BY token_hash
   HAVING c > 1;

   -- 3) 未作成のものだけ実行（同名がある索引は作り直さない・DROP しない）
   CREATE UNIQUE INDEX idx_share_links_token_hash
     ON share_links (token_hash);
   CREATE INDEX idx_share_links_shared_map_id
     ON share_links (shared_map_id);
   CREATE INDEX idx_share_revisions_shared_map_id
     ON share_revisions (shared_map_id);

   -- 4) 適用後の確認（3 行。idx_share_links_token_hash の sql に UNIQUE を含む）
   -- （1 と同じ SELECT）
   ```

2. **論理スキーマ**
   - `docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md` §5.1 に、上の 3 索引の**名前と UNIQUE の有無**を必ず書く。詳細手順は `share-setup.md` と本設計を参照してよい。

3. **本番 D1**
   - 対象は共有用の本番 D1（確認キー: `CF_SHARE_D1_DATABASE_ID`）。イラスト用や別用途の D1 には実行しない。
   - 手順: 存在確認 →（3 行・意味一致なら重複確認・CREATE をスキップ）→ 不足時のみ重複確認 → CREATE（未作成のものだけ）→ 確認 SELECT。
   - `sql` 判定は表・列・UNIQUE 有無の**意味一致**（文字完全一致は要求しない）。
   - 書き込み停止区間: CREATE が必要なときのみ。**重複確認の直前から、CREATE 完了および確認 SELECT まで**（確認と UNIQUE 作成の間に INSERT が入ると 0 行確認が無効になるため。「作成中だけ」では足りない）。作成スキップ時は停止不要。停止の手段（共有専用の停止スイッチは無く、時間帯の選択と告知で行う）、止めきれなかった場合（同じ `token_hash` の行が増えると UNIQUE 索引の作成が失敗するだけで、行は消えない。4.5.1 からやり直す）、中止・途中失敗時の解除条件（索引を 1 本も作っていなければ解除可。作成の途中で止めたときは、やり直しが終わるまで解除しない）は、share-setup.md §4.5 を正本とする。
   - 完了の証拠: 確認 SELECT の結果（3 索引の `name` / `sql`）を実装完了報告と PR 本文に残す。証拠が無ければ ROADMAP に #116 の完了行（完了の記載）は書かない（未実施の状態記録は可）。

4. **アプリ**
   - `client/src/server/share/**` のクエリ・型・テスト期待を変えない。

5. **完了条件（カード）**
   - `share-setup.md` に索引定義がある。
   - **本番 D1** に索引が存在することを確認 SQL で示せる（ローカル sqlite3 は文法確認専用）。
   - `ROADMAP.md` の「現在地」に #116 の完了行を足し、「最終更新」を実装完了日にする。

## 対象外

- `share_links` / `share_revisions` の CREATE TABLE 全文の新規正本化（論理スキーマは §5.1 のまま。今回は INDEX のみ）。
- アプリのクエリ書き換え・D1 batch・Workers バインディング経由のアクセス変更。
- 重複 `token_hash` の自動削除・マージ。
- 既存索引の DROP／改名（同名が別定義で既にある場合は手作業で判断し、計画のタスクで報告する。黙って上書きしない）。
- rows read・レイテンシの本番実測（索引の存在確認が完了条件。実測は別カード）。
- §4.2 級の退避・テーブル作り直し・Time Travel（INDEX 追加のみのため）。
- #114（往復まとめ）・#115（fetch タイムアウト）の再作業。

## テスト方針

- **文法確認（ローカル）**: `sqlite3 :memory:` の**別セッション**で次を固定する（UNIQUE 作成後に同じ DB へ重複 INSERT→再 CREATE する直列は使わない。UNIQUE 作成後は INSERT が先に失敗するため）。これは本番証拠の代替にしない。
  1. **重複あり**: 同じ `token_hash` を 2 行入れてから `CREATE UNIQUE INDEX` → 失敗すること。
  2. **重複なし**: CREATE 3 本が成功し、確認 SELECT が 3 行・意味一致すること。
  3. **既存索引スキップ**: 3 本作成後に同じ CREATE を再実行すると失敗すること／確認 SELECT で 3 行揃えば作成不要と判断できること。
- **手順チェックリスト**: `share-setup.md` の新節に、存在確認・（必要なら）重複確認・作成・確認 SELECT の順と早期終了分岐・書き込み停止区間を書く。実装タスクでその順どおりに**本番 D1**へ適用する。
- **Jest**: 新規のクライアントテストは必須としない（アプリ変更なし）。
- **verify**: `cd client && npm run verify` を最終タスクで通す。

## 更新するドキュメント（実装時）

- `docs/setup/share-setup.md`（**運用実行の正本**は同ファイルの索引追加節）:
  - 「既存／新規 D1 への索引追加（#116）」節（手動 SQL・確認・早期終了・停止区間）。
  - §4 の Phase 37 テーブル用意の直後から同節へ進む導線を 1 文足す。
  - §4.2（`share_links` 作り直し）: 消えるのは `share_links` 上の INDEX のみ。控え／作り直し対象は `idx_share_links_token_hash`（UNIQUE）と `idx_share_links_shared_map_id` の 2 本。作り直し後は索引追加節を再実行して 3 本の存在を確認する（`idx_share_revisions_shared_map_id` は §4.2 では消えないが同節で揃える）。
- `docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md` §5.1: 索引 3 本の名前と UNIQUE の有無を必ず追記。
- `ROADMAP.md`: 本番 D1 の存在確認証拠があるときだけ、「現在地」に #116 の**完了行**（完了の記載）を書く。証拠が無いときは完了行を書かず、「手順書まで完了・本番適用は未実施（完了にしていない）」という状態の記録だけを「現在地」に書いてよい。適用後に証拠がそろったら、その行を完了行へ書き換え、かんばん #116 を Done にする。「最終更新」を実装日に合わせる。
- 本設計書は決定の記録。SQL 文言を変える場合は本設計 → `share-setup.md` 索引節の順で両方を同一に保つ。

## 適用する知見

- 手動 DDL は `share-setup.md` に寄せ、コメント表と同じ「手動 SQL」形にする（運用の単一入口）。退避・作り直しまでは求めない。
- UNIQUE は作成前に重複検査（失敗してから調べるより、先に 0 行を確認する）。確認から CREATE までの窓で書き込みを止める。
- 秘密・本番の行内容をログやコミットに出さない（確認結果は索引の `name` / `sql` だけ）。
- アプリを触らない変更でも `npm run verify` と ROADMAP 同期を最終タスクに含める。

## リスクと緩和

- **既存の重複 `token_hash`**: UNIQUE が失敗する。緩和は作成前の GROUP BY 確認。重複時は **3 本とも作らず**、どのリンク行が衝突しているかを別途調査する（本カードでは自動解消しない）。
- **確認と CREATE の競合**: 重複確認後・UNIQUE 作成前の INSERT で確認が無効になる。緩和は停止区間を「重複確認の直前〜確認 SELECT まで」に広げる。手段・止めきれなかった場合・解除条件は share-setup.md §4.5 を正本とする。
- **同名索引が既に別定義である**: `sqlite_master` の `sql` を表・列・UNIQUE 有無の意味一致で判定し、一致すればスキップ。不一致なら DROP せず報告し、運用判断を仰ぐ。文字完全一致は要求しない。
- **誤った D1 への実行**: 手順の冒頭で `CF_SHARE_D1_DATABASE_ID` とダッシュボードの ID を照合する注意を `share-setup.md` に書く。wrangler は名前↔ID 対応確認後に名前で実行する。
- **§4.2 後の索引喪失**: `share_links` 作り直しは `share_links` 上の INDEX だけを消す。§4.2 の控え／再作成対象は `idx_share_links_token_hash` と `idx_share_links_shared_map_id`。作り直し後は索引追加節を再実行して 3 本を確認する（revisions 側は §4.2 では消えない）。
- **wrangler が使えない**: ダッシュボード手順と確認 SQL を同じ節に併記し、どちらの経路でも完了条件を満たせるようにする。どちらも到達不能なら未完了とし ROADMAP 完了行は書かない。
