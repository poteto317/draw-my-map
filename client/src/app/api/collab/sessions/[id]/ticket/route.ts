import { checkMutationRequest } from "@/server/checkMutationRequest";
import {
  createCollabApiDepsFromEnv,
  notConfiguredResponse,
} from "@/server/collab/createCollabApiDeps";
import { handleReissueCollabTicket } from "@/server/collab/handleCollabApi";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(
  incoming: Request,
  context: RouteContext,
): Promise<Response> {
  const request = await checkMutationRequest(incoming);
  if (request instanceof Response) return request;
  const deps = createCollabApiDepsFromEnv(process.env);
  if (!deps) return notConfiguredResponse();
  const { id } = await context.params;
  return handleReissueCollabTicket(request, id, deps);
}
