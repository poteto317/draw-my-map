/** @jest-environment node */
import { POST } from "@/app/api/csp-report/route";

const original = { ...process.env };

function post(ip: string): Promise<Response> {
  return POST(
    new Request("http://localhost/api/csp-report", {
      method: "POST",
      headers: { "content-type": "application/csp-report", "x-real-ip": ip },
      body: JSON.stringify({ "csp-report": { "effective-directive": "img-src" } }),
    }),
  );
}

beforeEach(() => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...original };
});

describe("POST /api/csp-report", () => {
  it("env の TRUSTED_IP_HEADER を読み、リミッタを呼び出しをまたいで共有する", async () => {
    process.env.TRUSTED_IP_HEADER = "x-real-ip";

    for (let i = 0; i < 60; i += 1) {
      expect((await post("192.0.2.1")).status).toBe(204);
    }

    expect((await post("192.0.2.1")).status).toBe(429);
    expect((await post("192.0.2.2")).status).toBe(204);
  });
});
