import {
  handleCspReport,
  processCspReportIpLimiter,
  processCspReportTotalLimiter,
} from "@/server/csp/handleCspReport";

export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleCspReport(request, {
    env: process.env,
    ipLimiter: processCspReportIpLimiter,
    totalLimiter: processCspReportTotalLimiter,
  });
}
