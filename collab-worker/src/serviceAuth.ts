import { isUsableSecret, secretFailureKey, timingSafeEqualStr } from "./secret.js";

/** サービス間の Bearer を確かめる。秘密が使えないときだけ理由をログに出し、不一致では出さない（fail-closed） */
export function requireServiceAuth(request: Request, secret: string | undefined): boolean {
  if (!isUsableSecret(secret)) {
    console.log(secretFailureKey("service", secret));
    return false;
  }
  const header = request.headers.get("Authorization") ?? "";
  return timingSafeEqualStr(header, `Bearer ${secret}`);
}
