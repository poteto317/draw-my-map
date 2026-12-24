import { collabSessionMutation } from "@/server/collab/collabRoutes";
import { handleEndCollabSession } from "@/server/collab/handleCollabApi";

export const dynamic = "force-dynamic";

export const POST = collabSessionMutation(handleEndCollabSession);
