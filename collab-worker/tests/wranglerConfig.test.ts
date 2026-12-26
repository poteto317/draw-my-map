describe("wrangler.toml", () => {
  // デプロイ後は保存方式を変えられないので、key-value 方式（new_classes）へ戻さないことを固定する
  it("CollabRoom を SQLite 方式で作る", async () => {
    // 型まで読み込むと @types/node が src の型検査にも入るので、パッケージ名を変数で渡す
    const wrangler: string = "wrangler";
    const { unstable_readConfig } = await import(wrangler);
    expect(unstable_readConfig({ config: "wrangler.toml" }).migrations).toEqual([
      { tag: "v1", new_sqlite_classes: ["CollabRoom"] },
    ]);
  }, 30_000);
});
