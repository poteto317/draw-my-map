import type { EmailSender } from "@/server/share/emailSender";
import { RESEND_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";

export type { EmailSender, EmailSendResult } from "@/server/share/emailSender";

export type ResendEmailSenderOptions = {
  apiKey: string;
  from: string;
  fetchImpl?: typeof fetch;
  enabled?: boolean;
};

/**
 * Resend HTTPS API 経由のメール送信。未設定時はネットワークせず no-op 成功。
 * 非 2xx / ネットワーク失敗は throw せず { ok: false }。
 * 時間切れは resend-network-error。
 */
export function createResendEmailSender(options: ResendEmailSenderOptions): EmailSender {
  const fetchImpl = options.fetchImpl ?? fetch;
  const configured =
    options.enabled !== false &&
    options.apiKey.trim().length > 0 &&
    options.from.trim().length > 0;

  return {
    async send(input) {
      if (!configured) {
        return { ok: true };
      }

      try {
        const response = await fetchImpl("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${options.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: options.from,
            to: input.to,
            subject: input.subject,
            text: input.text,
          }),
          signal: AbortSignal.timeout(RESEND_FETCH_TIMEOUT_MS),
        });
        if (!response.ok) {
          return { ok: false, reason: `resend-http-${response.status}` };
        }
        return { ok: true };
      } catch {
        return { ok: false, reason: "resend-network-error" };
      }
    },
  };
}
