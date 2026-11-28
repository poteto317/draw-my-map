import {
  shouldFallbackWebSpeechToServerStt,
  WEB_SPEECH_SERVER_FALLBACK_ERRORS,
} from "@/domain/voice/voiceInputServerFallback";

describe("voiceInputServerFallback", () => {
  it("定義済みの Web Speech エラーのみフォールバック対象", () => {
    for (const code of WEB_SPEECH_SERVER_FALLBACK_ERRORS) {
      expect(shouldFallbackWebSpeechToServerStt(code)).toBe(true);
    }
    expect(shouldFallbackWebSpeechToServerStt("not-allowed")).toBe(false);
    expect(shouldFallbackWebSpeechToServerStt("aborted")).toBe(false);
  });
});