import type { NextConfig } from "next";
import { buildHeaderRules } from "./src/config/securityHeaders";

const nextConfig: NextConfig = {
  reactCompiler: true,
  poweredByHeader: false,
  /** セキュリティヘッダーと、トークン画面の Referrer-Policy（L-1233。metadata と併用） */
  async headers() {
    return buildHeaderRules();
  },
};

export default nextConfig;
