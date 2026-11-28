type ReadBodyResult = { kind: "ok"; bytes: Uint8Array } | { kind: "too-large" } | { kind: "error" };

export async function readSttBodyWithinLimit(request: Request, maxBytes: number): Promise<ReadBodyResult> {
  if (request.body === null) return { kind: "ok", bytes: new Uint8Array(0) };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { kind: "too-large" };
      }
      chunks.push(value);
    }
  } catch {
    return { kind: "error" };
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { kind: "ok", bytes };
}

export type ParsedSttMultipartAudio =
  | { kind: "ok"; audio: Blob; fileName: string; mimeType: string }
  | { kind: "missing-audio" }
  | { kind: "error" };

export async function parseSttMultipartAudio(request: Request, bytes: Uint8Array): Promise<ParsedSttMultipartAudio> {
  const contentType = request.headers.get("content-type");
  if (contentType === null) return { kind: "error" };
  try {
    const parsed = await new Request("http://localhost/", {
      method: "POST",
      headers: { "content-type": contentType },
      body: new Blob([bytes as BlobPart], { type: contentType }),
    }).formData();
    const audio = parsed.get("audio");
    if (audio === null) return { kind: "missing-audio" };
    if (typeof audio === "string") return { kind: "error" };
    const fileName = "name" in audio && typeof audio.name === "string" && audio.name !== "" ? audio.name : "audio.webm";
    const mimeType = audio.type !== "" ? audio.type : "application/octet-stream";
    return { kind: "ok", audio, fileName, mimeType };
  } catch {
    return { kind: "error" };
  }
}