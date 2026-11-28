import {
  transcribeSttAudio,
  type SttClientErrorKind,
} from "@/services/stt/sttClient";

export const SERVER_STT_MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
] as const;

export const SERVER_STT_MAX_RECORDING_MS = 15_000;

export function resolveServerSttMimeType(
  isTypeSupported: (mime: string) => boolean,
): string | null {
  for (const mime of SERVER_STT_MIME_CANDIDATES) {
    if (isTypeSupported(mime)) return mime;
  }
  return null;
}

type TranscribeFn = (
  blob: Blob,
  mimeType: string,
  options?: { fetchImpl?: typeof fetch; signal?: AbortSignal },
) => Promise<{ ok: true; transcript: string } | { ok: false; error: SttClientErrorKind }>;

export type ServerSttSessionCallbacks = {
  readonly onTranscript: (text: string) => void;
  readonly onFailure: () => void;
};

export type ServerSttMediaRecorderCtor = {
  new (stream: MediaStream, options?: MediaRecorderOptions): MediaRecorder;
};

export type ServerSttSessionDeps = {
  readonly getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  readonly MediaRecorder: ServerSttMediaRecorderCtor;
  readonly isTypeSupported: (mime: string) => boolean;
  readonly transcribe?: TranscribeFn;
  readonly fetchImpl?: typeof fetch;
  readonly maxRecordingMs?: number;
};

export type ServerSttSession = {
  start: () => Promise<boolean>;
  stop: () => void;
  dispose: () => void;
};

export function createServerSttSession(
  callbacks: ServerSttSessionCallbacks,
  deps: ServerSttSessionDeps,
): ServerSttSession {
  const transcribe = deps.transcribe ?? transcribeSttAudio;
  const maxRecordingMs = deps.maxRecordingMs ?? SERVER_STT_MAX_RECORDING_MS;

  let active = false;
  let discardPending = false;
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chunks: Blob[] = [];
  let mimeType = "";
  let cyclePromise: Promise<void> | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const stopTracks = () => {
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
  };

  const finishRecording = async () => {
    const currentRecorder = recorder;
    const currentMime = mimeType;
    const currentChunks = chunks;
    const shouldDiscard = discardPending;
    recorder = null;
    chunks = [];
    clearTimer();
    if (currentRecorder === null) return;

    const blob = currentChunks.length > 0
      ? new Blob(currentChunks, { type: currentMime })
      : new Blob([], { type: currentMime });

    if (shouldDiscard || !active) {
      stopTracks();
      return;
    }

    const result = await transcribe(blob, currentMime, { fetchImpl: deps.fetchImpl });
    if (!active || discardPending) {
      stopTracks();
      return;
    }

    if (!result.ok) {
      active = false;
      stopTracks();
      callbacks.onFailure();
      return;
    }

    callbacks.onTranscript(result.transcript);

    if (active && !discardPending) {
      void beginCycle();
    } else {
      stopTracks();
    }
  };

  const beginCycle = async (): Promise<void> => {
    if (!active || discardPending) return;
    const selectedMime = resolveServerSttMimeType(deps.isTypeSupported);
    if (selectedMime === null) {
      active = false;
      stopTracks();
      callbacks.onFailure();
      return;
    }
    mimeType = selectedMime;
    try {
      if (stream === null) {
        stream = await deps.getUserMedia({ audio: true });
      }
      if (!active || discardPending) return;

      chunks = [];
      const nextRecorder = new deps.MediaRecorder(stream, { mimeType: selectedMime });
      recorder = nextRecorder;
      nextRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      nextRecorder.onstop = () => {
        void finishRecording();
      };
      nextRecorder.start();
      timer = setTimeout(() => {
        if (recorder === nextRecorder && recorder.state !== "inactive") {
          recorder.stop();
        }
      }, maxRecordingMs);
    } catch {
      active = false;
      stopTracks();
      callbacks.onFailure();
    }
  };

  return {
    start: async () => {
      if (active) return true;
      const selectedMime = resolveServerSttMimeType(deps.isTypeSupported);
      if (selectedMime === null) return false;
      active = true;
      discardPending = false;
      cyclePromise = beginCycle();
      await cyclePromise;
      return active;
    },
    stop: () => {
      discardPending = true;
      active = false;
      clearTimer();
      if (recorder !== null && recorder.state !== "inactive") {
        recorder.stop();
      } else {
        stopTracks();
      }
    },
    dispose: () => {
      discardPending = true;
      active = false;
      clearTimer();
      if (recorder !== null && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      recorder = null;
      chunks = [];
      stopTracks();
    },
  };
}