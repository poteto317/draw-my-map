# #171 共有情報の消去と別マップの保持を検証する
clearShareLocalMetaForMap をメモリ上のストレージで実行し、結果と保存された生の値を検証する。
2マップから片方を削除したら他方の全データを保持。最後の1件はキーごと削除。破損は skipped-read-error で不変。未作成の空ストアは ok で書込・削除なし。
保存済みの空ストアはキー削除、対象 ID 不在で他のマップがある場合はその内容を保持する。
2回目の getItem、removeItem、通常の setItem 失敗は write-error、容量超過の書き戻しは quota-exceeded。各失敗時も元データを保つ。
本体の挙動・公開型は変更せず、テストで保証する。外部サービスは使わない。対象 Jest と client の npm run verify で確認する。
