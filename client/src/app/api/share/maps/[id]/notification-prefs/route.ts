import { checkMutationRequest } from "@/server/checkMutationRequest";
import {
  createShareApiDepsFromEnv,
  notConfiguredResponse,
} from "@/server/share/createShareApiDeps";
import {
  handleGetShareNotificationPrefs,
  handlePatchShareNotificationPrefs,
} from "@/server/share/handleShareNotificationPrefsApi";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const deps = createShareApiDepsFromEnv(process.env, request);
  if (!deps) return notConfiguredResponse();
  const { id } = await context.params;
  return handleGetShareNotificationPrefs(
    request,
    { kind: "owner", sharedMapId: id },
    deps,
  );
}

export async function PATCH(
  incoming: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const request = await checkMutationRequest(incoming);
  if (request instanceof Response) return request;
  const deps = createShareApiDepsFromEnv(process.env, request);
  if (!deps) return notConfiguredResponse();
  const { id } = await context.params;
  return handlePatchShareNotificationPrefs(
    request,
    { kind: "owner", sharedMapId: id },
    deps,
  );
}
