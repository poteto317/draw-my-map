import { checkMutationRequest } from "@/server/checkMutationRequest";
import {
  createCollabApiDepsFromEnv,
  notConfiguredResponse,
} from "@/server/collab/createCollabApiDeps";
import { handleCreateCollabSession } from "@/server/collab/handleCollabApi";

export const dynamic = "force-dynamic";

export async function POST(incoming: Request): Promise<Response> {
  const request = await checkMutationRequest(incoming);
  if (request instanceof Response) return request;
  const deps = createCollabApiDepsFromEnv(process.env);
  if (!deps) return notConfiguredResponse();
  return handleCreateCollabSession(request, deps);
}
