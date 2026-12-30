type WranglerConfigSummary = {
  compatibility_flags?: string[];
  migrations?: unknown;
  workers_dev?: unknown;
  preview_urls?: unknown;
};

describe("wrangler.toml", () => {
  let config: WranglerConfigSummary = {};

  beforeAll(async () => {
    // 型まで読み込むと @types/node が src の型検査にも入るので、パッケージ名を変数で渡す
    const wrangler: string = "wrangler";
    const { unstable_readConfig } = await import(wrangler);
    config = unstable_readConfig({ config: "wrangler.toml" });
  }, 30_000);

  it("通知と退避で redirect: error を使えるようにする", () => {
    expect(config.compatibility_flags).toContain("fetch_redirect_error");
  });

  it("クライアントからの WebSocket 終了要求に自動で応答する", () => {
    expect(config.compatibility_flags).toContain("web_socket_auto_reply_to_close");
  });

  // デプロイ後は保存方式を変えられないので、key-value 方式（new_classes）へ戻さないことを固定する
  it("CollabRoom を SQLite 方式で作る", () => {
    expect(config.migrations).toEqual([
      { tag: "v1", new_sqlite_classes: ["CollabRoom"] },
    ]);
  });

  // ゾーン外の workers.dev やプレビュー URL を WAF レート制限の迂回路にしないことを固定する
  it("workers_dev を明示的に無効にする", () => {
    expect(config.workers_dev).toBe(false);
  });

  it("preview_urls を明示的に無効にする", () => {
    expect(config.preview_urls).toBe(false);
  });
});
