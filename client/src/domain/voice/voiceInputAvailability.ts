export function resolveVoiceInputAvailable(
  webSpeechSupported: boolean,
  sttAvailable: boolean,
): boolean {
  return webSpeechSupported || sttAvailable;
}

export function probeWebSpeechSupported(
  createProbe: () => { dispose(): void } | null,
): boolean {
  const probe = createProbe();
  const supported = probe !== null;
  probe?.dispose();
  return supported;
}