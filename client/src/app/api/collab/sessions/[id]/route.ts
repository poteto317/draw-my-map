import { collabSessionRead } from "@/server/collab/collabRoutes";
import { handleGetCollabSession } from "@/server/collab/handleCollabApi";

export const dynamic = "force-dynamic";

export const GET = collabSessionRead(handleGetCollabSession);
