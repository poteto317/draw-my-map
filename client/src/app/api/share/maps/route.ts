import {
  handleCreateShareMap,
  handleListShareMaps,
} from "@/server/share/handleShareApi";
import { shareRead, shareMutation } from "@/server/share/shareRoutes";

export const dynamic = "force-dynamic";

export const GET = shareRead(handleListShareMaps);

export const POST = shareMutation(handleCreateShareMap);
