import type { NextConfig } from "next";
import { buildHeaderRules } from "./src/config/securityHeaders";

const nextConfig: NextConfig = {
  reactCompiler: true,
  poweredByHeader: false,
  /** next dev が起動のたびに AGENTS.md へ更新の案内を書き込むのを止める（依存の更新は Dependabot で扱う） */
  experimental: { agentUpgrade: false },
  /** セキュリティヘッダーと、トークン画面の Referrer-Policy（L-1233。metadata と併用） */
  async headers() {
    return buildHeaderRules();
  },
};

export default nextConfig;
