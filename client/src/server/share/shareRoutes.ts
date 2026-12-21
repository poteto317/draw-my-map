import { checkMutationRequest } from "@/server/checkMutationRequest";
import { createShareApiDepsFromEnv, notConfiguredResponse } from "./createShareApiDeps";
import type { ShareApiDeps } from "./handleShareApi";

type Handler<Args extends unknown[]> = (
  request: Request,
  deps: ShareApiDeps,
  ...args: Args
) => Promise<Response>;

function shareRoute<Args extends unknown[]>(mutation: boolean, handle: Handler<Args>) {
  return async (incoming: Request, ...args: Args): Promise<Response> => {
    const request = mutation ? await checkMutationRequest(incoming) : incoming;
    if (request instanceof Response) return request;
    const deps = createShareApiDepsFromEnv(process.env, request);
    if (!deps) return notConfiguredResponse();
    return handle(request, deps, ...args);
  };
}

export function shareRead(handle: Handler<[]>) {
  return shareRoute<[]>(false, (request, deps) => handle(request, deps));
}

export function shareMutation(handle: Handler<[]>) {
  return shareRoute<[]>(true, (request, deps) => handle(request, deps));
}

function withParams<P>(handle: Handler<[P]>) {
  return async (request: Request, deps: ShareApiDeps, context: { params: Promise<P> }) =>
    handle(request, deps, await context.params);
}

export function shareReadWithParams<P>(handle: Handler<[P]>) {
  return shareRoute(false, withParams(handle));
}

export function shareMutationWithParams<P>(handle: Handler<[P]>) {
  return shareRoute(true, withParams(handle));
}
