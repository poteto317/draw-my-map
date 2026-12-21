import type { ServerSttSessionDeps } from "@/domain/voice/serverSttSession";

export function resolveBrowserServerSttSessionDeps(
  defaultTranscribe: ServerSttSessionDeps["transcribe"],
  partial?: Partial<ServerSttSessionDeps>,
  fetchImpl?: typeof fetch,
): ServerSttSessionDeps | null {
  const scope = globalThis as typeof globalThis & {
    navigator?: Navigator & { mediaDevices?: MediaDevices };
    MediaRecorder?: typeof MediaRecorder;
  };
  const mediaDevices = scope.navigator?.mediaDevices;
  const MediaRecorderCtor = scope.MediaRecorder;
  const baseDeps: ServerSttSessionDeps = {
    getUserMedia:
      partial?.getUserMedia
      ?? ((constraints) => mediaDevices!.getUserMedia(constraints)),
    MediaRecorder: partial?.MediaRecorder ?? MediaRecorderCtor!,
    isTypeSupported:
      partial?.isTypeSupported
      ?? ((mime) => MediaRecorderCtor!.isTypeSupported(mime)),
    fetchImpl,
    transcribe: partial?.transcribe ?? defaultTranscribe,
    maxRecordingMs: partial?.maxRecordingMs,
  };
  if (
    baseDeps.MediaRecorder === undefined
    || baseDeps.getUserMedia === undefined
    || baseDeps.isTypeSupported === undefined
  ) {
    return null;
  }
  return baseDeps;
}