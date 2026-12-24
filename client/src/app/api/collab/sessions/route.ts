import { collabMutation } from "@/server/collab/collabRoutes";
import { handleCreateCollabSession } from "@/server/collab/handleCollabApi";

export const dynamic = "force-dynamic";

export const POST = collabMutation(handleCreateCollabSession);
