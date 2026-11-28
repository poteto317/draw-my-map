import { createStandaloneHtmlDocument } from "@/services/imageExport/standaloneHtmlDocument";

const SAMPLE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50" fill="#fff"/></svg>';

function parseHtml(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

describe("createStandaloneHtmlDocument", () => {
  it("DOCTYPE・lang・charset を含む HTML 文書を返す", () => {
    const html = createStandaloneHtmlDocument({ mapName: "旅行", svg: SAMPLE_SVG });

    expect(html).toMatch(/^<!DOCTYPE html>/i);
    const doc = parseHtml(html);
    expect(doc.documentElement.getAttribute("lang")).toBe("ja");
    const charsetMeta = doc.querySelector("meta[charset]");
    expect(charsetMeta?.getAttribute("charset")?.toLowerCase()).toBe("utf-8");
  });

  it("mapName を title に入れ、< と & 等はエスケープされる", () => {
    const mapName = `A&B <tag>"'`;
    const html = createStandaloneHtmlDocument({ mapName, svg: SAMPLE_SVG });
    const title = parseHtml(html).querySelector("title");
    expect(title?.textContent).toBe(mapName);
    expect(html).toContain("<title>");
    expect(html).not.toContain(`<title>${mapName}</title>`);
  });

  it("渡した svg が body 内に含まれる", () => {
    const html = createStandaloneHtmlDocument({ mapName: "マップ", svg: SAMPLE_SVG });
    const doc = parseHtml(html);
    const svg = doc.body.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("xmlns")).toBe("http://www.w3.org/2000/svg");
    expect(svg?.querySelector("rect")).not.toBeNull();
  });

  it("script 要素と外部 http(s) の link/script/style 参照を含まない", () => {
    const html = createStandaloneHtmlDocument({ mapName: "オフライン", svg: SAMPLE_SVG });
    const doc = parseHtml(html);

    expect(doc.querySelectorAll("script")).toHaveLength(0);

    for (const el of doc.querySelectorAll("link, script, style")) {
      const tag = el.tagName.toLowerCase();
      const attrs =
        tag === "style"
          ? [el.textContent ?? ""]
          : [...el.attributes].map((a) => `${a.name}=${a.value}`);
      const joined = attrs.join(" ");
      expect(joined).not.toMatch(/https?:\/\//);
    }
  });

  it("ビューポートにフィットする CSS を含む", () => {
    const html = createStandaloneHtmlDocument({ mapName: "フィット", svg: SAMPLE_SVG });
    expect(html).toMatch(/svg\s*\{[^}]*max-width:\s*100%/);
    expect(html).toMatch(/svg\s*\{[^}]*max-height:\s*100%/);
    expect(html).toMatch(/html\s*,\s*body\s*\{[^}]*height:\s*100%/);
    expect(html).toMatch(/body\s*\{[^}]*height:\s*100%/);
  });
});