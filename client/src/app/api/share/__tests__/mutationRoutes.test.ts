/** @jest-environment node */
import { readdirSync } from "node:fs";
import { join } from "node:path";

jest.mock("@/auth", () => ({ auth: jest.fn() }));

function normalizeRoutePath(file: string): string {
  return file.replaceAll("\\", "/");
}

it.each(["maps/edit/route.ts", "maps\\edit\\route.ts", "maps/edit\\route.ts"])(
  "経路の相対パス %s の区切りをスラッシュに統一する",
  (file) => {
    expect(normalizeRoutePath(file)).toBe("maps/edit/route.ts");
  },
);

it("共有・共同編集の全変更ルートで依存生成前に送信元と形式を検査する", async () => {
  jest.replaceProperty(process, "env", { NODE_ENV: "test" });
  let count = 0;
  try {
    for (const group of ["share", "collab"]) {
      const root = join(__dirname, "../..", group);
      for (const entry of readdirSync(root, { recursive: true, encoding: "utf8" })) {
        const file = normalizeRoutePath(entry);
        if (!file.endsWith("/route.ts")) continue;
        const routes = await import(join(root, file));
        for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
          if (!routes[method]) continue;
          if (group === "collab" && ["evacuate/route.ts", "drop-participant/route.ts"].includes(file)) continue;
          count++;
          for (const [origin, status] of [["https://other.test", 403], ["https://maps.test", 415]] as const) {
            const request = new Request(`https://maps.test/api/${group}/${file}`, {
              method, headers: { origin }, body: "text",
            });
            const result = await routes[method](request);
            expect({ file, method, status: result.status }).toEqual({ file, method, status });
            expect(result.headers.get("Cache-Control")).toBe("private, no-store");
            expect(await result.json()).toEqual({ ok: false, reason: "invalid-request" });
            expect(request.bodyUsed).toBe(false);
          }
        }
      }
    }
    expect(count).toBe(26);
  } finally {
    jest.restoreAllMocks();
  }
});
