# #169 共同編集サービスの拒否と競合

本体の挙動を変えず、実サービスとメモリストアを使う。第三者の leave、空 token とマップ削除済みの有効な edit リンクの join は not-found。drop は各 ID が空なら invalid-request、不在と非 active（creating / failed / ended）は not-found。空 ID の退避は invalid-request、不在と creating / failed への有効な退避は not-found。
上記は参加者、セッション行（status を含む）、部屋、既存成果物が不変で R2 書き込みなし。正常な入力と既存データで対象の分岐に到達させる。
退避の確定競合は completeSession が false で再取得が ended でないケース。競合相手の変更を保持し、not-found と自分の一時成果物だけの削除、部屋を切断しないことを確認する。削除自体の障害は対象外。
対象分岐のカバレッジと client の npm run verify で確認する。
