import { checkMutationRequest } from "@/server/checkMutationRequest";
import { readCollabEnvConfig } from "./collabConfig";
import { createCollabApiDepsFromEnv, notConfiguredResponse } from "./createCollabApiDeps";
import type { CollabApiDeps } from "./handleCollabApi";

type SessionContext = { params: Promise<{ id: string }> };
type Handler = (request: Request, deps: CollabApiDeps) => Promise<Response>;
type SessionHandler = (
  request: Request,
  sessionId: string,
  deps: CollabApiDeps,
) => Promise<Response>;
type WorkerHandler = (
  request: Request,
  deps: CollabApiDeps & { serviceSecret: string },
) => Promise<Response>;

async function withDeps(request: Request, handle: Handler): Promise<Response> {
  const deps = createCollabApiDepsFromEnv(process.env);
  if (!deps) return notConfiguredResponse();
  return handle(request, deps);
}

async function withCheckedDeps(
  incoming: Request,
  binary: boolean,
  handle: Handler,
): Promise<Response> {
  const request = await checkMutationRequest(incoming, binary);
  if (request instanceof Response) return request;
  return withDeps(request, handle);
}

function withSessionId(handle: SessionHandler, context: SessionContext): Handler {
  return async (request, deps) => {
    const { id } = await context.params;
    return handle(request, id, deps);
  };
}

export function collabSessionRead(handle: SessionHandler) {
  return async (request: Request, context: SessionContext): Promise<Response> =>
    withDeps(request, withSessionId(handle, context));
}

export function collabMutation(handle: Handler) {
  return async (incoming: Request): Promise<Response> =>
    withCheckedDeps(incoming, false, handle);
}

export function collabSessionMutation(
  handle: SessionHandler,
  { binary = false }: { binary?: boolean } = {},
) {
  return async (incoming: Request, context: SessionContext): Promise<Response> =>
    withCheckedDeps(incoming, binary, withSessionId(handle, context));
}

/** Worker からの呼び出し用。ブラウザの送信元は無いので検査せず、ハンドラが Authorization を確かめる */
export function collabWorkerCallback(handle: WorkerHandler) {
  return async (request: Request): Promise<Response> => {
    const serviceSecret = readCollabEnvConfig(process.env)?.serviceSecret;
    if (!serviceSecret) return notConfiguredResponse();
    return withDeps(request, (req, deps) => handle(req, { ...deps, serviceSecret }));
  };
}
