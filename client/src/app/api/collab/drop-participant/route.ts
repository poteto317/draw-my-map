import { collabWorkerCallback } from "@/server/collab/collabRoutes";
import { handleCollabDropParticipant } from "@/server/collab/handleCollabApi";

export const dynamic = "force-dynamic";

/**
 * Worker grace 脱落 → D1 参加者削除。
 * Authorization: Bearer CF_COLLAB_SERVICE_SECRET
 * Headers: x-collab-session-id, x-collab-user-id
 */
export const POST = collabWorkerCallback(handleCollabDropParticipant);
