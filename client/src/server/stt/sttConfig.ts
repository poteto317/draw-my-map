import { DEFAULT_ALLOWED_HOSTS, readAllowedHosts } from "@/server/requestOrigin";

export const STT_MAX_AUDIO_BYTES = 25 * 1024 * 1024;
export const STT_DEFAULT_MODEL = "whisper-1";

export const STT_DEFAULT_ALLOWED_HOSTS = DEFAULT_ALLOWED_HOSTS;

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
  return readAllowedHosts(env.STT_ALLOWED_HOSTS);
}

export function readSttConfig(env: Record<string, string | undefined>): SttConfig | null {
  const apiKey = readEnv(env, "OPENAI_API_KEY");
  if (apiKey === undefined) return null;
  const model = readEnv(env, "STT_OPENAI_MODEL") ?? STT_DEFAULT_MODEL;
  return { apiKey, model, allowedHosts: readSttAllowedHosts(env) };
}