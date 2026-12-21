/**
 * メール通知（Resend）用 env。欠落しても共有 API 自体は有効のまま。
 * 配線の主ゲートは isShareEmailDeliveryEnabled（未設定時は emailSender 未注入）。
 * createResendEmailSender の no-op は単体利用時のフォールバック。
 */
export type ShareEmailEnvConfig = {
  apiKey: string;
  from: string;
  enabled?: boolean;
};

/** 本番配線で emailSender を注入するかを決める（未設定時は未注入→getEmail ループごと skip） */
export function isShareEmailDeliveryEnabled(
  config: ShareEmailEnvConfig,
): boolean {
  if (config.enabled === false) return false;
  return config.apiKey.trim().length > 0 && config.from.trim().length > 0;
}

/** Resend 用。共有必須 env とは独立（欠落でも null にしない） */
export function readShareEmailEnvConfig(
  env: Record<string, string | undefined>,
): ShareEmailEnvConfig {
  const apiKey =
    typeof env.EMAIL_RESEND_API_KEY === "string" ? env.EMAIL_RESEND_API_KEY : "";
  const from = typeof env.EMAIL_FROM === "string" ? env.EMAIL_FROM : "";
  const rawEnabled = env.EMAIL_ENABLED;
  if (rawEnabled === "true") {
    return { apiKey, from, enabled: true };
  }
  if (rawEnabled === "false") {
    return { apiKey, from, enabled: false };
  }
  return { apiKey, from };
}
