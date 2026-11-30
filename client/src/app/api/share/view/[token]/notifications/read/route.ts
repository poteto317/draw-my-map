import {
  createShareApiDepsFromEnv,
  notConfiguredResponse,
} from "@/server/share/createShareApiDeps";
import { handleMarkShareNotificationsRead } from "@/server/share/handleShareNotificationsApi";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  const deps = createShareApiDepsFromEnv(process.env, request);
  if (!deps) return notConfiguredResponse();
  const { token } = await context.params;
  return handleMarkShareNotificationsRead(
    request,
    { kind: "token", token },
    deps,
  );
}
