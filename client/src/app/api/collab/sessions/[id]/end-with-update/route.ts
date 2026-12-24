import { collabSessionMutation } from "@/server/collab/collabRoutes";
import { handleEndCollabSessionWithUpdate } from "@/server/collab/handleCollabApi";

export const dynamic = "force-dynamic";

export const POST = collabSessionMutation(handleEndCollabSessionWithUpdate, { binary: true });
