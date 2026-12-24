import { auth } from "@/auth";
import { toShareSession, type ShareSession } from "@/domain/share/shareSession";

export async function sessionFromAuth(): Promise<ShareSession> {
  const session = await auth();
  return toShareSession(session?.user);
}
