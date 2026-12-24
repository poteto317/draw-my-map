import { collabWorkerCallback } from "@/server/collab/collabRoutes";
import { handleCollabEvacuate } from "@/server/collab/handleCollabApi";

export const dynamic = "force-dynamic";

/**
 * Worker TTL 退避 ingest。
 * Authorization: Bearer CF_COLLAB_SERVICE_SECRET
 * Header: x-collab-session-id
 * Body: yjs update（octet-stream）。空は拒否。
 */
export const POST = collabWorkerCallback(handleCollabEvacuate);
