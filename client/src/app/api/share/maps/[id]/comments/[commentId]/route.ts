import { checkMutationRequest } from "@/server/checkMutationRequest";
import {
  createShareApiDepsFromEnv,
  notConfiguredResponse,
} from "@/server/share/createShareApiDeps";
import { handleDeleteComment } from "@/server/share/handleShareCommentsApi";

export const dynamic = "force-dynamic";

export async function DELETE(
  incoming: Request,
  context: { params: Promise<{ id: string; commentId: string }> },
): Promise<Response> {
  const request = await checkMutationRequest(incoming);
  if (request instanceof Response) return request;
  const deps = createShareApiDepsFromEnv(process.env, request);
  if (!deps) return notConfiguredResponse();
  const { id, commentId } = await context.params;
  return handleDeleteComment(request, { kind: "owner", sharedMapId: id }, commentId, deps);
}
