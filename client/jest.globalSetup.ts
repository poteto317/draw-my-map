// Jest の親プロセスで、テストの環境を作る前に 1 回だけ走る。ここで本物のプロセスの時間帯を変えると、
// --runInBand でも並列のワーカー（親の環境変数を引き継ぐ）でも、ホストの時間帯によらず Asia/Tokyo で動く。
// テストファイルの先頭で process.env.TZ を書いても、Jest はファイルごとに process.env の写しを渡すので効かない。
export default function globalSetup(): void {
  process.env.TZ = "Asia/Tokyo";
}
