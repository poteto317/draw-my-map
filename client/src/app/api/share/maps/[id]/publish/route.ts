import { checkMutationRequest } from "@/server/checkMutationRequest";
import {
  createShareApiDepsFromEnv,
  notConfiguredResponse,
} from "@/server/share/createShareApiDeps";
import { handlePublishShareMap } from "@/server/share/handleShareApi";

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
  return handlePublishShareMap(request, id, deps);
}
