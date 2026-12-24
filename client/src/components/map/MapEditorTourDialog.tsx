import type { UseMapEditorTourAndPresentationReturn } from "@/hooks/useMapEditorTourAndPresentation";
import type { useNodes } from "@/hooks/useNodes";
import { TourEditorDialog } from "./LazyEditorDialogs";

type MapEditorTourDialogProps = Pick<
  UseMapEditorTourAndPresentationReturn,
  "tourEditor" | "tourHeaderDisabled" | "previewTourStep"
> & {
  tour: ReturnType<typeof useNodes>["tour"];
  onMouseClick: () => void;
};

export function MapEditorTourDialog({
  tour,
  tourEditor,
  tourHeaderDisabled,
  previewTourStep,
  onMouseClick,
}: MapEditorTourDialogProps) {
  if (tourEditor.screen !== "open") return null;
  return (
    <TourEditorDialog
      tour={tour}
      selectedStepId={tourEditor.selectedStepId}
      titleDraft={tourEditor.titleDraft}
      captionDraft={tourEditor.captionDraft}
      editDisabled={tourHeaderDisabled}
      dialogNotices={tourEditor.dialogNotices}
      focusRequest={tourEditor.focusRequest}
      onFocusRequestApplied={tourEditor.consumeFocusRequest}
      onTitleDraftChange={tourEditor.setTitleDraft}
      onCaptionDraftChange={tourEditor.setCaptionDraft}
      onSelectStep={tourEditor.selectStep}
      onPreviewStep={previewTourStep}
      onCreateTour={tourEditor.submitCreateTour}
      onSetTitle={tourEditor.submitSetTitle}
      onRemoveTour={tourEditor.submitRemoveTour}
      onAddStep={tourEditor.submitAddStep}
      onRemoveStep={tourEditor.submitRemoveSelectedStep}
      onMoveStepUp={tourEditor.submitMoveSelectedStepUp}
      onMoveStepDown={tourEditor.submitMoveSelectedStepDown}
      onOverwriteStep={tourEditor.submitOverwriteSelectedStep}
      onSetCaption={tourEditor.submitSetCaption}
      onClose={tourEditor.close}
      onMouseClick={onMouseClick}
    />
  );
}
