# Draw My Map — エージェント向けルール

このファイルはClaude CodeとCodexの両方が読む共通ルールの正本。`CLAUDE.md`はこのファイルを取り込むだけにし、ルールは必ずここへ書く。

## 言語

すべての返答・コードレビューコメント・レビュー概要・修正提案は日本語で書く。ただしコード上の識別子、コマンド、エラーメッセージ、技術固有名詞、ライブラリ名はそのまま英語表記でよい。

## 実装は必ずサブエージェント駆動で進める

実装計画（`docs/superpowers/plans/*.md`）に沿った機能実装・リファクタリングは、すべてサブエージェント駆動で行う。インライン実行（メインセッションで直接タスクを実行する方式）は、ユーザーが明示的に指示した場合を除き使わない。計画ファイル冒頭に`superpowers:executing-plans`を選択肢として示す記述があっても、それはインライン実行にあたるため、ユーザーの明示指示がない限りこのリポジトリでは使わない。

### 進め方

1. 計画ファイルのタスク単位で、新しいサブエージェントを1つずつ起動する。タスクを複数同時に走らせない（共有ファイルの競合を避けるため、前タスクのレビュー完了後に次へ進む）。
2. サブエージェントへ渡すもの: 該当タスク本文、計画の`Global Constraints`、依存する前タスクの`Interfaces`。メインセッションの会話履歴には依存させない。
3. 各タスクの完了後に、実装とは別のサブエージェントで二段階レビューを行う。
   - 仕様適合: 計画のタスク本文・Global Constraintsを満たすか。
   - コード品質: 既存コードの命名・責務分割・テスト方針に沿うか。
4. レビュー指摘は同じ実装サブエージェントへ戻して修正し、再レビューで解消を確認してから次タスクへ進む。元の実装者へメッセージを送れない場合は、タスク本文・前回の報告・指摘を渡した新しい実装サブエージェントで代替してよい。
5. 全タスク完了後、`client`ディレクトリで`npm run verify`を実行し、成功を確認してから完了を報告する。

### ツール別の実行方法

- **Claude Code**: `superpowers:subagent-driven-development`スキルに従い、`Agent`ツールでサブエージェントを起動する。
- **Codex**: サブエージェント（子エージェント）起動機能で同じ手順を実行する。機能が使えない環境では、タスクごとに新しいCodexセッション（`codex exec`）を起動し、計画のタスク本文を入力として渡す。レビューも別セッションで行う。

どちらの場合も、実装者とレビュアーは別のエージェントにする。

## 計画と実装の規約

- 実装前に`superpowers:writing-plans`相当の計画（`docs/superpowers/plans/YYYY-MM-DD-<name>.md`）を用意する。設計が必要な場合は先に`docs/superpowers/specs/`へ設計を書く。
- TDD: 実装コードより先に対応テストを追加し、REDを確認する。
- `client`変更後は`client`ディレクトリで`npm run verify`を実行する。
- 実装が完了した段階で、同じブランチ（同じPR）の中で`ROADMAP.md`も更新する。実装計画の最終タスクとして`ROADMAP.md`の更新を含め、マージ前にコミットする。更新する内容は、実装済みの項目のチェックボックス、「現在地」（完了した項目、進行中のPhase、次の未完了項目）、「最終更新」の日付。実装していない項目は完了にしない。
- コミットメッセージはConventional Commits形式（例: `feat(map): ...`）。

### 設計文書と履歴の更新先

- `docs/architecture/overview.md` は共通方針と各文書への案内を400行以内にまとめ、§2.2 の依存表と脚注もここで更新する。層や機能ごとの詳細は同じディレクトリの該当文書に書く。
- 設計文書では、ファイル名を列挙するだけの場合はディレクトリを示す。変動するファイル数・テスト数・カバレッジは記載せず、設計の根拠や仕様上の数値は残す。
- `ROADMAP.md` の「現在地」には直近の完了内容、進行中のPhase、次の未完了項目、`docs/roadmap-history.md` へのリンクだけを置く。過去の完了内容や実装・検証の詳細は履歴にまとめ、記録済みの内容は重複させない。

## 実装完了後のブランチの扱い（マージ前の扱い。マージ後は「PRマージ後の後処理」に従う）

- **既定の作業場所はメインのチェックアウト**（リポジトリのクローン先ルート）で、feature ブランチを切って進める。**git worktree は既定では使わない**（ルート切替や環境の不整合で止まりやすいため）。
- **worktree を使うのは例外だけ**: 同じリポジトリを別セッション／別エージェントがすでに実装中で、メインの作業ツリーを同時に使えないとき。その場合のみ `.worktrees/<branch>` を作り、作業と検証をそこに閉じる。ユーザーが明示的に worktree を指示した場合も同様。
- 例外で worktree を使っているときも、その中で `main` へ切り替えない。マージ後の `git pull --ff-only` はメインのチェックアウトで行う。
- dev-flow-kitの開発ループ（下の「開発フロー」）で進める場合は、ループの起動（`/feature`、`/dev-flow --resume`、自動連結による各コマンドの起動）をコミット・push・Pull Request作成・mainへのマージの指示とみなし、確認を求めずに各コマンドの手順どおり最後まで進める。
  - マージは`pr-merge`の手順で行い、Rebaseマージにする。`dev-flow-pr-review`を別々の視点で2周終えていること、未解決のレビュースレッドが無いこと、失敗しているCIチェックが無いこと、CIの`client`と`collab-worker`のどちらか一方でも成功していないとき（チェックが無い場合を含む）は[developer-guide.mdの1.4](docs/development/developer-guide.md#14-github-actions-とローカル検証)のローカル検証の条件を満たすことを確かめてから行う。満たさない場合はマージせずに停止して報告する。ブランチ保護を迂回するオプション（`--admin`など）は使わない。
  - マージ後は、メインのチェックアウトで`git pull --ff-only`を実行して最新にし、続けて「PRマージ後の後処理」を行う。
- 開発ループの外で作業する場合は、ユーザーが明示的に指示しない限り、mainへのマージ、push、Pull Request作成、worktreeやブランチの削除は行わない。全タスクの完了・最終レビュー・`npm run verify`成功の後は、ブランチをそのまま保持し（`superpowers:finishing-a-development-branch`の選択肢3）、完了報告ではブランチ名・（例外で作った場合のみ）worktreeのパス・未決事項だけを伝え、選択肢の確認はしない。

## Pull Requestレビュー

- レビューはすべて日本語で書き、レビュー全体の概要、承認可否とその理由、検出した指摘（前回レビューから解消された指摘を含む）、インラインコメント、修正提案を含める。
- 指摘がない場合も、結論を「指摘なし」「承認推奨」などの日本語で書く。
- レビュー指摘への対応が終わったら、すべての指摘のインラインコメントのスレッドに、日本語で返信したうえで、`gh api graphql`の`resolveReviewThread`ミューテーションで必ずResolveする。コミットとプッシュの後に行う。
  - 対応した指摘: 対応内容と、対応したコミットのIDを返信する。
  - 対応しない指摘: 対応しない理由（根拠となる事実、影響の有無、既存の慣行や仕様との関係など）を必ず具体的に返信する。理由のコメントなしにResolveしてはいけない。
  - ユーザーの判断が必要で、判断が確定していない指摘だけは、判断の依頼を返信したうえで、未解決のまま残す。
- 詳細な規定文は`.github/copilot-instructions.md`にある。このファイルと`.github/copilot-instructions.md`は内容を一致させて保つ。万一食い違う場合は、PRレビューとマージ後の後処理については`.github/copilot-instructions.md`を優先する。

## PRマージ後の後処理

PRのマージ後は次の順で後処理を行う。

1. マージされた変更と`ROADMAP.md`を照合し、完了した項目、進行中のPhase、現在地、次の未完了項目に変更があれば`ROADMAP.md`を更新する。実装時に更新済みであれば、差分がないことの確認だけでよい。
2. 更新が不要な場合も、ロードマップと実装が一致していることを確認する。
3. ベースブランチの最新状態と検証結果を確認してから、マージ済みのローカル feature ブランチを整理する。例外で feature worktree を使っていた場合は、削除前にその worktree の`.claude/dev-flow/`の中身をメインのチェックアウトの`.claude/dev-flow/`へ戻す（「開発フロー」の「再開」の項）。
4. ベースブランチに未コミット変更があり、メインのチェックアウトで後処理できない場合だけ、最新のリモートブランチから隔離 worktree を作って後処理する（上書きやリセットはしない）。それ以外はメインのチェックアウトで後処理する。

## 開発フロー（dev-flow-kit）

機能開発は、dev-flow-kit（https://github.com/poteto317/dev-flow-kit 。ローカルではリポジトリを任意の場所に clone し、そのルートを `$DEV_FLOW_KIT` とする）の開発ループで進める。

- **起動方法**: Claude Code で `/feature [機能の説明]` を実行する。機能の説明を省くと、ロードマップから次の未完了項目を選ぶ。以降は確認が必要なときだけ止まり、次の順に自動で進む。
  `feature` → `refactor-srp` → `review-loop` → `commit-ja` → `pr-ja` → `pr-review-loop` → `pr-merge` → `review-digest` → `lessons-push`
- **マージと後処理**: `pr-merge`でPRをマージした後、`review-digest`へ進む前に「PRマージ後の後処理」（ROADMAPの照合、メインのチェックアウトでの検証、マージ済みローカルブランチと、例外で作っていた worktree の整理）を行う。リモートのブランチは削除しない。
- **依頼の言い換え**: 「次の機能を実装して」「ロードマップを進めて」「開発ループを回して」などの依頼は、`/feature` の起動として扱い、Skill ツールで `dev-flow-kit:feature` を起動する。途中のステップだけを頼まれた場合（例: 「SRP リファクタリングして」「レビューループを回して」「PR を作って」）は、該当するコマンド（`dev-flow-kit:refactor-srp` など）を起動する。その 1 ステップだけでよい場合は `--only` を付ける。
- **再開**: 中断したフローは `/dev-flow --resume` で再開する。状態（`state.json`・`review-log.md`・`script-candidates/`）は git 管理外の `.claude/dev-flow/` に置き、次の規則に従う。同時に進めるフローは 1 つだけにする。
  - **記録する項目**: state.json を作るとき、更新するとき、各手順を始めるとき、サブエージェントを起動するときと完了を受けたときに、dev-flow-kit の形式の項目に加えて `agent`（Claude Code は `claude-code`、Codex は `codex`、Cursor は `cursor`）と `updatedAt`（`date '+%Y-%m-%dT%H:%M:%S%z'` の値）を書く。feature ブランチを切ったら `branch` も書く。**例外で** worktree を作ったときだけ `worktree`（絶対パス）を書く。「PRマージ後の後処理」を終えたら `postMerge: true` を書く。dev-flow-kit のコマンドの手順で state.json を更新するときも、これらの項目は消さずに残す。
  - **前のフローの記録の退避**: `/feature` の手順1で state.json を作る前に、メインのチェックアウトの `.claude/dev-flow/` に完了したフロー（`completed` に `lessons-push` がある）の state.json・`review-log.md`・`script-candidates/` などがあれば、`.claude/dev-flow/archive-pr<PR番号>/`（PR が無ければ `archive-<日付>/`）へ移す。前のフローの周回や「対応不要」の判定を、次のフローへ持ち込まない。
  - **状態の置き場所（既定）**: `.claude/dev-flow/` はメインのチェックアウトを正本にする。進捗（`completed`・`current`・`loop`・`pr`・`reviewEvidence` など）もここに置く。
  - **状態の置き場所（例外で worktree を使うときだけ）**: 実装用の worktree を作ったら、`.claude/dev-flow/` の中身をその worktree の `.claude/dev-flow/` へ移し、以降はそこを正本にする。メインの state.json は、`feature`・`branch`・`worktree`・`agent`・`updatedAt` だけを持つ案内に書き換え、進捗は書かない。「PRマージ後の後処理」で worktree を削除する前に、worktree の `.claude/dev-flow/` の中身をメインへ戻し（案内は上書きしてよい）、戻した state.json から `worktree` を消してから、`review-digest` と `lessons-push` はメインで進める。完了した state.json は、次の `/feature` で退避するまで残してよい。
  - **作業する場所**: 既定はメインのチェックアウト。例外で worktree を使っている間だけ、dev-flow-kit の「プロジェクト直下」をその worktree と読み替え、`.claude/dev-flow/`・git・検証も worktree の絶対パスで実行する。
  - **再開先の決め方**: `/dev-flow --resume` はメインのチェックアウトで実行する。メインの state.json に `worktree` があり、その worktree が存在すれば、その worktree の state.json から再開し、作業もその worktree で行う。`worktree` が無ければ、メインの state.json から再開する。`worktree` が指す worktree が存在しない場合は、メインの state.json に進捗があればメインから再開し、進捗が無ければ再開せずに報告する。`completed` に `pr-merge` があり `postMerge` が `true` でなければ、`review-digest` へ進む前に「PRマージ後の後処理」（状態のメインへの戻しを含む）から再開する。
  - **別のエージェントとの競合の確認**: 再開と `/feature` の開始の前に、メインの state.json と（あれば）worktree の state.json を読み、次のどれかに当たれば、作業も state.json の上書きもせずに `AskUserQuestion`（無い環境ではユーザーへの質問）で進め方を確認する。`/feature` の手順1の「既にあれば上書きする」よりこの確認を優先する。競合でメインを使えないと判明したときだけ worktree 例外を検討する。
    - `agent` が自分と異なり、フローが完了していない（`completed` に `lessons-push` が無い）。
    - `agent` が自分と同じでも、`updatedAt` が 30 分以内で、その更新をこのセッションで行った記録が無い（同じ種類のエージェントの別のセッションが進めている可能性がある）。
    - `/feature` の開始時に、完了していないフローの state.json がある。
- **実装前の確認**: `$DEV_FLOW_KIT/lessons/review-lessons.md` の「優先度 A のチェックリスト」を確認し、今回の変更に関係する項目は本文も読む。
- **プラグインが使えない環境**（Codex など）: `$DEV_FLOW_KIT/commands/` の各コマンドのファイルを上の順に読み、その手順に従う。
- **優先順位**: このファイルのほかのルールと dev-flow-kit のコマンドの指示が食い違う場合は、このリポジトリのルールに従う。
