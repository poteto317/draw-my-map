import nextConfig from "../../../next.config";
import { buildHeaderRules } from "@/config/securityHeaders";

describe("next.config", () => {
  it("X-Powered-By を出さない", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it("React Compiler の設定を残す", () => {
    expect(nextConfig.reactCompiler).toBe(true);
  });

  it("headers() はセキュリティヘッダーの規則を返す", async () => {
    const headersFn = nextConfig.headers;
    expect(typeof headersFn).toBe("function");
    await expect(headersFn!()).resolves.toEqual(buildHeaderRules());
  });
});
