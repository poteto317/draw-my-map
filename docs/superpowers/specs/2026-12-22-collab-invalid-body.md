# #173 共同編集の開始と参加で本文の拒否を検証する
開始・参加の両ハンドラで壊れた JSON は400、上限超過は413。配列・null と、開始時の localMapId、documentJson（通常開始）、sharedMapId、参加時の token が非文字列の場合は400 invalid-request。正常な外側 JSON 内の変換不能な documentJson は実サービスを通して400 invalid-document。
各ケースで現行の reason と HTTP status、Cache-Control: private, no-store、セッション・参加者行が追加されないことを検証。認証と他の項目は有効にし、本文の拒否を検証できる条件にする。
本体の挙動・公開型は変更せず、テストで保証する。外部サービスは使わない。対象 Jest と client の npm run verify で確認する。
