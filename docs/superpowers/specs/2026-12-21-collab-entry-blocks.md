# #153 共同編集の機能制限
domain/collab の resolveCollabEntryBlocks(session) が全 CollabBlockedEntry を網羅する Record<CollabBlockedEntry, string | null> を返す。既存の単一判定を再利用し、種別追加時に抜けが型エラーになるようにする。
MapEditor はセッションから一括で導出し、保存や共有画面を含む公開操作までの全14か所で参照する。共有画面を開く操作と公開の制限を区別し、再接続時の文言、アウトライン出力、状態変化後の判定を維持する。別の入力制限やセッションの使用中判定には手を加えない。
全種別と各セッション状態の組合せをテストし、MapEditor の単一判定呼び出しをなくす。既存挙動は変えない。
