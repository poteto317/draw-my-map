export const mapImageExportImporters = {
  svg: () => import("@/services/imageExport/createMapSvgExport"),
  html: () => import("@/services/imageExport/createStandaloneHtmlExport"),
  png: () => import("@/services/imageExport/mapPngRasterizer"),
};
