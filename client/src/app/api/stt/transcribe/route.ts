import { handleSttTranscribeRequest } from "@/server/stt/handleSttRequest";
import { createSttRouteDeps } from "@/server/stt/createSttRouteDeps";

export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleSttTranscribeRequest(request, createSttRouteDeps(process.env));
}