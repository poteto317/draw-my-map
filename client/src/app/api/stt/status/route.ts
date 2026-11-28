import { handleSttStatusRequest } from "@/server/stt/handleSttRequest";

export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  return handleSttStatusRequest(request, { env: process.env });
}