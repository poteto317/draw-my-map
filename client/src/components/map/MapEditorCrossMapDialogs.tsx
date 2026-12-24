import { CrossMapSearchDialog } from "@/components/layout/CrossMapSearchDialog";
import type { useCrossMapCorpus } from "@/hooks/useCrossMapCorpus";
import type { useCrossMapDialogs } from "@/hooks/useCrossMapDialogs";
import type { useNodes } from "@/hooks/useNodes";
import { BrokenMapLinksDialog } from "./LazyEditorDialogs";

type MapEditorCrossMapDialogsProps = {
  crossMapDialogs: ReturnType<typeof useCrossMapDialogs>;
  corpus: ReturnType<typeof useCrossMapCorpus>["corpus"];
  storageMode: "persistent" | "protected";
  removeNodeMapLink: ReturnType<typeof useNodes>["removeNodeMapLink"];
  onMouseClick: () => void;
};

export function MapEditorCrossMapDialogs({
  crossMapDialogs,
  corpus,
  storageMode,
  removeNodeMapLink,
  onMouseClick,
}: MapEditorCrossMapDialogsProps) {
  return (
    <>
      {crossMapDialogs.crossMapSearchOpen && (
        <CrossMapSearchDialog
          corpus={corpus}
          storageMode={storageMode}
          onSelectMatch={crossMapDialogs.selectCrossMapSearchMatch}
          onClose={crossMapDialogs.closeCrossMapSearch}
          onMouseClick={onMouseClick}
        />
      )}
      {crossMapDialogs.brokenLinksDialogOpen && (
        <BrokenMapLinksDialog
          corpus={corpus}
          onNavigateToSource={crossMapDialogs.navigateToBrokenLinkSource}
          onRemoveCurrentMapLink={removeNodeMapLink}
          onClose={crossMapDialogs.closeBrokenLinksDialog}
          onMouseClick={onMouseClick}
        />
      )}
    </>
  );
}
