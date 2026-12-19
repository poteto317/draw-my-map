import { checkMutationRequest } from "@/server/checkMutationRequest";
import {
  createShareApiDepsFromEnv,
  notConfiguredResponse,
} from "@/server/share/createShareApiDeps";
import { handleReplyCommentThread } from "@/server/share/handleShareCommentsApi";

export const dynamic = "force-dynamic";

export async function POST(
  incoming: Request,
  context: { params: Promise<{ token: string; threadId: string }> },
): Promise<Response> {
  const request = await checkMutationRequest(incoming);
  if (request instanceof Response) return request;
  const deps = createShareApiDepsFromEnv(process.env, request);
  if (!deps) return notConfiguredResponse();
  const { token, threadId } = await context.params;
  return handleReplyCommentThread(request, { kind: "token", token }, threadId, deps);
}
