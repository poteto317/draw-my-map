import { checkMutationRequest } from "@/server/checkMutationRequest";
import {
  createShareApiDepsFromEnv,
  notConfiguredResponse,
} from "@/server/share/createShareApiDeps";
import { handleMarkShareNotificationsRead } from "@/server/share/handleShareNotificationsApi";

export const dynamic = "force-dynamic";

export async function POST(
  incoming: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const request = await checkMutationRequest(incoming);
  if (request instanceof Response) return request;
  const deps = createShareApiDepsFromEnv(process.env, request);
  if (!deps) return notConfiguredResponse();
  const { id } = await context.params;
  return handleMarkShareNotificationsRead(
    request,
    { kind: "owner", sharedMapId: id },
    deps,
  );
}
