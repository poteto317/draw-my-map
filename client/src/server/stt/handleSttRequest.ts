import { checkRequestOrigin } from "@/server/requestOrigin";
import { clientIpFromRequest, readTrustedClientIpConfig } from "@/server/clientIp/trustedClientIp";
import type { FixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";
import { readBytesWithinLimit } from "@/server/common/requestBody";
import { parseSttMultipartAudio } from "@/server/stt/sttRequestBody";
import { readSttAllowedHosts, readSttConfig, STT_MAX_AUDIO_BYTES } from "@/server/stt/sttConfig";
import { SttError } from "@/server/stt/sttErrors";
import type { WhisperTranscriber } from "@/server/stt/openaiWhisperTranscriber";

const STT_POST_ORIGIN = { postContentType: "multipart/form-data" } as const;

export type SttRouteDeps = {
  env: Record<string, string | undefined>;
  rateLimiter: FixedWindowRateLimiter;
  transcriber: WhisperTranscriber;
};

function errorResponse(code: string, status: number): Response {
  return Response.json({ error: code }, { status });
}

export function handleSttStatusRequest(request: Request, { env }: Pick<SttRouteDeps, "env">): Response {
  if (!checkRequestOrigin(request, "GET", readSttAllowedHosts(env))) return errorResponse("forbidden", 403);
  const config = readSttConfig(env);
  if (config === null) return Response.json({ available: false });
  return Response.json({ available: true });
}

export async function handleSttTranscribeRequest(request: Request, deps: SttRouteDeps): Promise<Response> {
  if (!checkRequestOrigin(request, "POST", readSttAllowedHosts(deps.env), STT_POST_ORIGIN)) {
    return errorResponse("forbidden", 403);
  }

  // 大きすぎると申告された本文では、レート制限を消費しない
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > STT_MAX_AUDIO_BYTES) return errorResponse("too-large", 413);

  const clientIp = clientIpFromRequest(request, readTrustedClientIpConfig(deps.env));
  if (!deps.rateLimiter.take(`stt:ip:${clientIp}`)) {
    return errorResponse("rate-limited", 429);
  }

  const config = readSttConfig(deps.env);
  if (config === null) return errorResponse("not-configured", 503);

  const read = await readBytesWithinLimit(request, STT_MAX_AUDIO_BYTES);
  if (read.kind === "too-large") return errorResponse("too-large", 413);
  if (read.kind === "error") return errorResponse("invalid-request", 400);

  const parsed = await parseSttMultipartAudio(request, read.bytes);
  if (parsed.kind === "missing-audio" || parsed.kind === "error") return errorResponse("invalid-request", 400);

  let transcript: string;
  try {
    transcript = await deps.transcriber({
      audio: parsed.audio,
      fileName: parsed.fileName,
      mimeType: parsed.mimeType,
      signal: request.signal,
    });
  } catch (error) {
    if (error instanceof SttError) return errorResponse(error.kind, 502);
    return errorResponse("upstream", 502);
  }

  const trimmed = transcript.trim();
  if (trimmed === "") return errorResponse("invalid-request", 400);

  return Response.json({ transcript: trimmed });
}