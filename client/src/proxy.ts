import { NextResponse, type ProxyConfig } from "next/server";
import { buildContentSecurityPolicy } from "@/config/contentSecurityPolicy";

// next.config の headers() はビルド時に固定されるため、実行時の env を使う CSP はここで付ける
export function proxy(): NextResponse {
  const response = NextResponse.next();
  response.headers.set(
    "Content-Security-Policy-Report-Only",
    buildContentSecurityPolicy({
      wsOrigin: process.env.CF_COLLAB_WS_ORIGIN,
      isDev: process.env.NODE_ENV === "development",
    }),
  );
  return response;
}

// /api を除くのは、Proxy が API のリクエスト本文の扱いに影響しないようにするため
export const config: ProxyConfig = {
  matcher: [
    "/((?!api(?:/|$)|_next/static(?:/|$)|_next/image(?:/|$)|favicon\\.ico$).*)",
  ],
};
