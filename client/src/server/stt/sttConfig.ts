import { aiAssistHostName } from "@/server/aiAssist/aiAssistRequestOrigin";

export const STT_MAX_AUDIO_BYTES = 25 * 1024 * 1024;
export const STT_DEFAULT_MODEL = "whisper-1";

export const STT_DEFAULT_ALLOWED_HOSTS = ["localhost", "127.0.0.1", "[::1]"] as const;

export const STT_RATE_LIMIT = { limit: 20, windowMs: 60_000 } as const;

export type SttConfig = {
  apiKey: string;
  model: string;
  allowedHosts: ReadonlySet<string>;
};

function readEnv(env: Record<string, string | undefined>, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

export function readSttAllowedHosts(env: Record<string, string | undefined>): ReadonlySet<string> {
  const hosts = new Set<string>(STT_DEFAULT_ALLOWED_HOSTS);
  for (const item of (readEnv(env, "STT_ALLOWED_HOSTS") ?? "").split(",")) {
    if (item.trim() === "") continue;
    const hostName = aiAssistHostName(item);
    if (hostName !== null) hosts.add(hostName);
  }
  return hosts;
}

export function readSttConfig(env: Record<string, string | undefined>): SttConfig | null {
  const apiKey = readEnv(env, "OPENAI_API_KEY");
  if (apiKey === undefined) return null;
  const model = readEnv(env, "STT_OPENAI_MODEL") ?? STT_DEFAULT_MODEL;
  return { apiKey, model, allowedHosts: readSttAllowedHosts(env) };
}