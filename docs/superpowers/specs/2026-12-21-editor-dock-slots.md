# #152 Dockの表示定義を分離する
MapEditor の dockSlotNodes のJSXを components/map/MapEditorDockSlots.tsx に移し、機能別に型付きの状態・操作・refを渡す。既存のボタンコンポーネントを再利用し、複雑なスロットを小さなコンポーネントまたは生成関数に分ける。MapEditor には生成呼び出しを残す。
buildEditorDockSlots の表示順・モード・非表示の判定を維持する。空スロットを作らず、DOM構造、無効理由、フォーカス、先読み、操作と通知を変えない。再描画でボタンを不用意に再マウントしない。
#151 後の2,986行を基準に350行以上削減。無関係な圧縮はしない。既存テストを変更せず新規テストと npm run verify で検証。
