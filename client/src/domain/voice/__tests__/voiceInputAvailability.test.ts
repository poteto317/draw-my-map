import { resolveVoiceInputAvailable } from "@/domain/voice/voiceInputAvailability";

describe("resolveVoiceInputAvailable", () => {
  it("Web Speech または STT のいずれかで利用可", () => {
    expect(resolveVoiceInputAvailable(true, false)).toBe(true);
    expect(resolveVoiceInputAvailable(false, true)).toBe(true);
    expect(resolveVoiceInputAvailable(true, true)).toBe(true);
    expect(resolveVoiceInputAvailable(false, false)).toBe(false);
  });
});