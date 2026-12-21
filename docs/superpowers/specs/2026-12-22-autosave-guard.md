# #170 自動保存の予約後の保存禁止を検証する
既存のフックを実際にマウントし fake timers で変更後に保存予約を作る。同じ条件で書き込める対照も置く。
再描画せず getLocalSaveEnabled の返す値を false にした後、タイマー発火でも writeBody が呼ばれないこと。別ケースで禁止直後に flushPendingSave が unchanged を返し、許可に戻しても旧予約による書き込みがないこと。
予約中に conflictState を conflict に切り替えても保存しないこと。effect の後始末で到達しない内部条件は強制せず、外からの挙動を固定する。タイマーの再確認ガードを一時的に外した場合の失敗を確認する。
本体の挙動・公開型は変更せず、テストで保証する。外部サービスは使わない。対象 Jest と client の npm run verify で確認する。
