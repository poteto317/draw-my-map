import { readJsonWithinLimit } from "@/server/common/requestBody";

/** AI 支援 API と同じ JSON 上限（既存に合わせる） */
export const DEFAULT_MAX_JSON_BODY_BYTES = 256 * 1024;

/** 上限内で読み、JSON として解釈する。超過は 413、読取失敗・不正 JSON は 400 の応答を返す */
export async function readJsonBody(
  request: Request,
  maxBodyBytes: number,
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const result = await readJsonWithinLimit(request, maxBodyBytes);
  if (result.ok) return result;
  const status = result.reason === "too-large" ? 413 : 400;
  return { ok: false, response: Response.json(result, { status }) };
}
