# #161 API クライアントの共通化
client/src/services/http に fetch の解決、JSON付きPOST・PATCHの準備、ShareResult の解析、リクエスト実行を集約する。共有、コメント、通知、共同編集の4クライアントで全操作に適用。公開シグネチャ、注入fetchとglobalThisへのbind、未提供時の初期化例外を維持する。shareApiClient からの parseShareResult と resolveFetch の再エクスポートで互換性を保つ。
fetch の同期例外と Promise の拒否を { ok: false, reason: "network-error" } に変える。JSONの解析不能・応答形式の不備は invalid-response、サーバーの失敗理由と不正文書の除外件数は既存仕様を維持する。URLのエンコード、HTTPメソッド、本文なしのヘッダー省略、共同編集終了時のバイナリのコピーと application/octet-stream を変えない。
共有と共同編集の全操作の例外、正常系、解析、既存のコメントと通知を検証する。チケット再発行の通信失敗時は既存の再試行を維持し、not-found と区別する。client で npm run verify を実行する。
ユーザーが共同編集の終了・退出を実行して network-error になった場合、画面の編集状態と文書を保持し、「通信エラーのため、共同編集の終了結果を確認できません。」または「通信エラーのため、共同編集の退出結果を確認できません。」と表示する。成否を断定せず、自動再送も成功処理も行わない。手動再試行は可能。古いセッションの応答は無視する。サーバーが返した他のエラーや通常の接続管理の扱いは維持する。
