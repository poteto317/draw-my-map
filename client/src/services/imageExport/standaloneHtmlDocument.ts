const STANDALONE_HTML_FIT_STYLE = [
  "html, body {",
  "  height: 100%;",
  "  margin: 0;",
  "}",
  "body {",
  "  display: flex;",
  "  align-items: center;",
  "  justify-content: center;",
  "}",
  "svg {",
  "  max-width: 100%;",
  "  max-height: 100%;",
  "}",
].join("\n");

export function createStandaloneHtmlDocument(options: {
  mapName: string;
  svg: string;
}): string {
  const doc = document.implementation.createHTMLDocument(options.mapName);
  doc.documentElement.setAttribute("lang", "ja");

  const charsetMeta = doc.createElement("meta");
  charsetMeta.setAttribute("charset", "utf-8");
  doc.head.prepend(charsetMeta);

  const style = doc.createElement("style");
  style.textContent = STANDALONE_HTML_FIT_STYLE;
  doc.head.append(style);

  const template = doc.createElement("template");
  template.innerHTML = options.svg;
  doc.body.append(...template.content.childNodes);

  return `<!DOCTYPE html>${doc.documentElement.outerHTML}`;
}