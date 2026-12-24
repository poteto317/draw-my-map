import { collabMutation } from "@/server/collab/collabRoutes";
import { handleCollabJoin } from "@/server/collab/handleCollabApi";

export const dynamic = "force-dynamic";

export const POST = collabMutation(handleCollabJoin);
