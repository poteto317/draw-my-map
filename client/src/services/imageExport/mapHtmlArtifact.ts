export function createMapHtmlBlob(html: string): Blob {
  return new Blob([html], { type: "text/html;charset=utf-8" });
}