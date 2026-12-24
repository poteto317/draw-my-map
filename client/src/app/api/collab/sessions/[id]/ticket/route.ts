import { collabSessionMutation } from "@/server/collab/collabRoutes";
import { handleReissueCollabTicket } from "@/server/collab/handleCollabApi";

export const dynamic = "force-dynamic";

export const POST = collabSessionMutation(handleReissueCollabTicket);
