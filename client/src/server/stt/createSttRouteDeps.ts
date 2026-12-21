import { createFixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";
import { createOpenAIWhisperTranscriber } from "@/server/stt/openaiWhisperTranscriber";
import type { SttRouteDeps } from "@/server/stt/handleSttRequest";
import { readSttConfig, STT_DEFAULT_MODEL, STT_RATE_LIMIT } from "@/server/stt/sttConfig";

const sttRateLimiter = createFixedWindowRateLimiter(STT_RATE_LIMIT);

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