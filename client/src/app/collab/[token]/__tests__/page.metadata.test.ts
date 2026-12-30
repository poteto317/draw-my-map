jest.mock("@/components/collab/CollabEditorPage", () => ({
  CollabEditorPage: () => null,
}));

import CollabTokenPage, { metadata } from "@/app/collab/[token]/page";
import { CollabEditorPage } from "@/components/collab/CollabEditorPage";
import nextConfig from "../../../../../next.config";

it("編集リンクのトークンを解決して共同編集画面にそのまま渡す", async () => {
  for (const token of ["Edit_A-1", "Edit_b-2"]) {
    const page = await CollabTokenPage({ params: Promise.resolve({ token }) });
    expect(page.type).toBe(CollabEditorPage);
    expect(page.props).toEqual({ token });
  }
});

describe("collab/[token] page metadata（L-1233）", () => {
  it("robots は noindex / nofollow（トークン URL を索引させない）", () => {
    expect(metadata.robots).toEqual({
      index: false,
      follow: false,
    });
  });

  it("referrer は no-referrer（平文トークンを Referer に載せない）", () => {
    expect(metadata.referrer).toBe("no-referrer");
  });
});

describe("collab/[token] HTTP Referrer-Policy（L-1233）", () => {
  it("next.config headers に /collab 向け Referrer-Policy: no-referrer がある", async () => {
    const headersFn = nextConfig.headers;
    expect(typeof headersFn).toBe("function");
    const headers = await headersFn!();
    const collab = headers.find((entry) => entry.source.includes("/collab"));
    expect(collab).toBeDefined();
    expect(collab!.headers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "Referrer-Policy",
          value: "no-referrer",
        }),
      ]),
    );
  });
});
