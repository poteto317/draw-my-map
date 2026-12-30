jest.mock("@/components/share/ShareViewerPage", () => ({
  ShareViewerPage: () => null,
}));

import ShareTokenPage, { metadata } from "@/app/share/[token]/page";
import { ShareViewerPage } from "@/components/share/ShareViewerPage";

it("共有リンクのトークンを解決して閲覧画面にそのまま渡す", async () => {
  for (const token of ["View_C-3", "View_d-4"]) {
    const page = await ShareTokenPage({ params: Promise.resolve({ token }) });
    expect(page.type).toBe(ShareViewerPage);
    expect(page.props).toEqual({ token });
  }
});

describe("share/[token] page metadata", () => {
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
