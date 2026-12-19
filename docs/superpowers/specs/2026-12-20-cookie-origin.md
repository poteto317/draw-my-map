# #133 Cookie 認証を使う変更操作の送信元確認

共有と共同編集の変更系ルート26件（コメント、通知、トークン経路を含む）で、依存生成・認証・本文処理の前に共通検査を行う。GET とサービス秘密で認証する evacuate、drop-participant は対象外。

Origin がある場合は自アプリのオリジン（スキーム・ホスト・ポート）と一致する場合だけ許可する。null、空、不正形式、パス付き、複数値は拒否し、Sec-Fetch-Site で救済しない。Origin が欠落したときだけ Sec-Fetch-Site: same-origin を許可する。両方欠落も403。自オリジンは AUTH_URL、NEXT_PUBLIC_APP_URL の順に最初の非空設定の origin、未設定なら request.url の origin。設定不正は拒否し、Host・転送ヘッダーを直接信用しない（L-1231）。共有リンク発行専用の origin は使わない。

次にメディア型を検査する。本文なしなら Content-Type 省略可。不正な指定または本文ありで省略なら415。通常は application/json（charset 等のパラメーター可）、end-with-update のみ従来の application/octet-stream を維持。Content-Length だけに頼らない。送信元違反は415より優先。JSON 構文や必須入力のエラーは従来どおり400、サイズ制限も維持する。空本文の許可は必須入力を免除しない。既存の非キャッシュ応答とエラー形式を保つ。

ルート一覧と実配線を照合するテストで漏れを防ぐ（L-060）。既存のブラウザ操作、内部 API、共同編集終了を回帰確認し、プロキシ構成・手動実行時の設定を資料に記す。
