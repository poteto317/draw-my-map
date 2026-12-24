import { collabSessionMutation } from "@/server/collab/collabRoutes";
import { handleLeaveCollabSession } from "@/server/collab/handleCollabApi";

export const dynamic = "force-dynamic";

export const POST = collabSessionMutation(handleLeaveCollabSession);
