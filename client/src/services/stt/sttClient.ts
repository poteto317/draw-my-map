import { readProperty } from "@/domain/shared/unknownRecord";

export type SttClientErrorKind =
  | "forbidden"
  | "not-configured"
  | "too-large"
  | "rate-limited"
  | "upstream"
  | "invalid-request"
  | "network";

const SERVER_ERROR_CODES: ReadonlySet<string> = new Set([
  "forbidden",
  "not-configured",
  "too-large",
  "rate-limited",
  "upstream",
  "invalid-request",
]);

export type SttRequestOptions = {
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
};

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function kindFromStatus(status: number): SttClientErrorKind {
  if (status === 503) return "not-configured";
  if (status === 429) return "rate-limited";
  if (status === 403) return "forbidden";
  if (status === 413) return "too-large";
  if (status === 400) return "invalid-request";
  return "upstream";
}

function kindFromBody(status: number, body: unknown): SttClientErrorKind {
  const code = readProperty(body, "error");
  if (typeof code === "string" && SERVER_ERROR_CODES.has(code)) {
    return code as SttClientErrorKind;
  }
  return kindFromStatus(status);
}

async function readJsonResponse(response: Response): Promise<{ status: number; body: unknown }> {
  const text = await response.text();
  return { status: response.status, body: parseJson(text) };
}

export async function fetchSttStatus(options: SttRequestOptions = {}): Promise<{ available: boolean }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl("/api/stt/status", {
      method: "GET",
      signal: options.signal,
    });
    if (!response.ok) return { available: false };
    const body = parseJson(await response.text());
    return readProperty(body, "available") === true ? { available: true } : { available: false };
  } catch {
    return { available: false };
  }
}

function extensionForMime(mimeType: string): string {
  if (mimeType.includes("webm")) return "webm";
  if (mimeType.includes("mp4") || mimeType.includes("m4a")) return "m4a";
  if (mimeType.includes("mpeg") || mimeType.includes("mp3")) return "mp3";
  if (mimeType.includes("wav")) return "wav";
  return "dat";
}

export async function transcribeSttAudio(
  blob: Blob,
  mimeType: string,
  options: SttRequestOptions = {},
): Promise<{ ok: true; transcript: string } | { ok: false; error: SttClientErrorKind }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const form = new FormData();
  const fileName = `audio.${extensionForMime(mimeType)}`;
  form.append("audio", blob, fileName);
  try {
    const response = await fetchImpl("/api/stt/transcribe", {
      method: "POST",
      body: form,
      signal: options.signal,
    });
    const { status, body } = await readJsonResponse(response);
    if (!response.ok) {
      return { ok: false, error: kindFromBody(status, body) };
    }
    const transcript = readProperty(body, "transcript");
    if (typeof transcript !== "string" || transcript.trim() === "") {
      return { ok: false, error: "upstream" };
    }
    return { ok: true, transcript: transcript.trim() };
  } catch {
    return { ok: false, error: "network" };
  }
}