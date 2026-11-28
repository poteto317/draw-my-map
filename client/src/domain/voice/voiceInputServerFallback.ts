export const WEB_SPEECH_SERVER_FALLBACK_ERRORS = new Set([
  "network",
  "service-not-allowed",
  "audio-capture",
]);

export function shouldFallbackWebSpeechToServerStt(errorCode: string): boolean {
  return WEB_SPEECH_SERVER_FALLBACK_ERRORS.has(errorCode);
}