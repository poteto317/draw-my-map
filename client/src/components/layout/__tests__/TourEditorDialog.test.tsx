import { fireEvent, render, screen } from "@testing-library/react";
import { TourEditorDialog } from "@/components/layout/TourEditorDialog";

function renderDialog() {
  const onCreateTour = jest.fn();
  render(
    <TourEditorDialog
      tour={undefined}
      selectedStepId={null}
      titleDraft="見学"
      captionDraft=""
      editDisabled={false}
      dialogNotices={{ sequence: 0, status: null, alert: null }}
      focusRequest={null}
      onFocusRequestApplied={jest.fn()}
      onTitleDraftChange={jest.fn()}
      onCaptionDraftChange={jest.fn()}
      onSelectStep={jest.fn()}
      onPreviewStep={jest.fn()}
      onCreateTour={onCreateTour}
      onSetTitle={jest.fn()}
      onRemoveTour={jest.fn()}
      onAddStep={jest.fn()}
      onRemoveStep={jest.fn()}
      onMoveStepUp={jest.fn()}
      onMoveStepDown={jest.fn()}
      onOverwriteStep={jest.fn()}
      onSetCaption={jest.fn()}
      onClose={jest.fn()}
      onMouseClick={jest.fn()}
    />,
  );
  return { onCreateTour, title: screen.getByLabelText("ツアーのタイトル") };
}

describe("TourEditorDialog", () => {
  it.each([[{ isComposing: true }], [{ keyCode: 229 }], [{ repeat: true }]])(
    "タイトル欄は、IME の変換中・押し続けの Enter（%o）では作成しない（L-474・L-408）",
    (init) => {
      const { onCreateTour, title } = renderDialog();

      fireEvent.keyDown(title, { key: "Enter", ...init });
      expect(onCreateTour).not.toHaveBeenCalled();

      fireEvent.keyDown(title, { key: "Enter" });
      expect(onCreateTour).toHaveBeenCalledTimes(1);
    },
  );
});
