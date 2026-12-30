// 先読みと描画で同じ import を使い、同じモジュールを別のチャンクで二度取得しない。
export const loadCrossMapSearchDialog = () => import("./CrossMapSearchDialog");
export const loadCrossMapSearchResults = () => import("./CrossMapSearchResults");
export const preloadCrossMapSearch = () =>
  Promise.all([loadCrossMapSearchDialog(), loadCrossMapSearchResults()]).catch(() => undefined);

export const preloadBrokenMapLinks = () => import("./BrokenMapLinksDialog").catch(() => undefined);
export const preloadRelationPartnerPicker = () => import("./RelationPartnerPickerDialog").catch(() => undefined);
export const preloadBranchExtract = () => import("./BranchExtractDialog").catch(() => undefined);
export const preloadAppSettings = () => import("./AppSettingsDialog").catch(() => undefined);
export const preloadDockCustomize = () => import("./DockCustomizeDialog").catch(() => undefined);
export const preloadOutlineImport = () => import("./OutlineImportDialog").catch(() => undefined);
export const preloadTourEditor = () => import("./TourEditorDialog").catch(() => undefined);
export const preloadBranchMove = () => import("./BranchMoveDialog").catch(() => undefined);
export const preloadLabelReplace = () => import("./LabelReplaceDialog").catch(() => undefined);
export const preloadNodeMerge = () => import("./NodeMergeDialog").catch(() => undefined);
export const preloadNodeSplit = () => import("./NodeSplitDialog").catch(() => undefined);
