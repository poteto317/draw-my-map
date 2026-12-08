import { isIP } from "node:net";

/** 信頼できる IP が取れないときのキー（全員で 1 つの枠を共有する） */
export const UNKNOWN_CLIENT_IP = "unknown";

/** TRUSTED_PROXY_HOPS の上限。実際の構成は 1〜2 段で、超える値は設定の誤りとみなす（L-752） */
export const TRUSTED_PROXY_HOPS_MAX = 10;

export type TrustedClientIpConfig =
  | { kind: "none" }
  | { kind: "single"; header: "cf-connecting-ip" | "x-real-ip" }
  | { kind: "forwarded-for"; hops: number };

const NONE: TrustedClientIpConfig = { kind: "none" };

// 前後の空白・改行を除き、空白だけは未設定とみなす（L-752）
function readEnv(env: Record<string, string | undefined>, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

/** 未設定は既定の 1。1〜TRUSTED_PROXY_HOPS_MAX の 10 進の整数でなければ null（既定へ黙って戻さない。L-044） */
function readProxyHops(raw: string | undefined): number | null {
  if (raw === undefined) return 1;
  if (!/^[0-9]+$/.test(raw)) return null;
  const hops = Number(raw);
  return hops >= 1 && hops <= TRUSTED_PROXY_HOPS_MAX ? hops : null;
}

/** env から読む。未設定・不正は { kind: "none" }（どのヘッダーも信頼しない） */
export function readTrustedClientIpConfig(
  env: Record<string, string | undefined>,
): TrustedClientIpConfig {
  const header = readEnv(env, "TRUSTED_IP_HEADER")?.toLowerCase();
  if (header === "cf-connecting-ip" || header === "x-real-ip") {
    return { kind: "single", header };
  }
  // 3 つ以外の値は、別のヘッダーへ切り替えず信頼しない側へ倒す（L-044）
  if (header !== "x-forwarded-for") return NONE;
  const hops = readProxyHops(readEnv(env, "TRUSTED_PROXY_HOPS"));
  return hops === null ? NONE : { kind: "forwarded-for", hops };
}

/** IP の形でなければ unknown。IPv6 は小文字にそろえるだけ（IPv4 射影アドレスも IPv4 に直さない） */
function toClientIp(value: string | undefined): string {
  const trimmed = value?.trim() ?? "";
  return isIP(trimmed) === 0 ? UNKNOWN_CLIENT_IP : trimmed.toLowerCase();
}

/** config で許したヘッダーだけを読む。取れなければ UNKNOWN_CLIENT_IP */
export function clientIpFromRequest(
  request: Request,
  config: TrustedClientIpConfig,
): string {
  if (config.kind === "none") return UNKNOWN_CLIENT_IP;
  if (config.kind === "single") {
    return toClientIp(request.headers.get(config.header) ?? undefined);
  }
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded === null) return UNKNOWN_CLIENT_IP;
  // 先頭はクライアントが自由に書ける。手前の信頼するプロキシが足した末尾側から数える（L-1029）。
  // 項目が足りなければ添字が負になり undefined → unknown（先頭側へは戻らない）
  const items = forwarded.split(",");
  return toClientIp(items[items.length - config.hops]);
}
