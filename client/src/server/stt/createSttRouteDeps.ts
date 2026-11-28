import { createShareRateLimiter } from "@/server/share/shareRateLimit";
import { createOpenAIWhisperTranscriber } from "@/server/stt/openaiWhisperTranscriber";
import type { SttRouteDeps } from "@/server/stt/handleSttRequest";
import { readSttConfig, STT_DEFAULT_MODEL, STT_RATE_LIMIT } from "@/server/stt/sttConfig";

const sttRateLimiter = createShareRateLimiter(STT_RATE_LIMIT);

export function createSttRouteDeps(env: Record<string, string | undefined>): SttRouteDeps {
  const config = readSttConfig(env);
  return {
    env,
    rateLimiter: sttRateLimiter,
    transcriber: createOpenAIWhisperTranscriber(
      config ?? { apiKey: "", model: STT_DEFAULT_MODEL },
    ),
  };
}