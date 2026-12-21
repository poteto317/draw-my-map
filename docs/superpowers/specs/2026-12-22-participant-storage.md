# #172 参加者ストレージとマップ操作の制限を検証する
既存の createCollabJoinStorageSession.test.ts で writeBody と rebaseSnapshot 後の readBody、他セッションと localStorage の不変性、バックアップの解除と未登録時 null を維持する。Storage.prototype.setItem の呼び出しがないことを確認し、必ずスパイを復元する。
registerFlush は公開 API に実行口がないため、解除関数を呼べることと登録・解除で保存やコールバック実行がないことを確認する。内部 Set には依存しない。
CollabJoinShell が MapEditor に渡すマップ間移動と切り出しはそれぞれ失敗と対応するエラー通知を返し、ローカル正本を書き換えない。
本体の挙動・公開型は変更せず、テストで保証する。外部サービスは使わない。対象 Jest と client の npm run verify で確認する。
session.storage の setItem と removeItem も直接呼び、既存キーの値が変わらないことを各操作後に確認する。
