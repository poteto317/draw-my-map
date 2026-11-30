import {
  shouldApplyNoteFocusRequestToken,
  shouldSwitchNodeNoteToEditForFocus,
} from "@/domain/nodes/noteFocusRequestToken";

describe("noteFocusRequestToken", () => {
  describe("shouldApplyNoteFocusRequestToken", () => {
    it("同一値は適用しない（初回マウント含む）", () => {
      expect(shouldApplyNoteFocusRequestToken(undefined, undefined)).toBe(false);
      expect(shouldApplyNoteFocusRequestToken(1, 1)).toBe(false);
    });

    it("undefined から数値、または単調増加で適用する", () => {
      expect(shouldApplyNoteFocusRequestToken(undefined, 1)).toBe(true);
      expect(shouldApplyNoteFocusRequestToken(1, 2)).toBe(true);
    });

    it("減少・undefined 化は適用しない", () => {
      expect(shouldApplyNoteFocusRequestToken(2, 1)).toBe(false);
      expect(shouldApplyNoteFocusRequestToken(1, undefined)).toBe(false);
    });
  });

  describe("shouldSwitchNodeNoteToEditForFocus", () => {
    it("編集可能かつプレビュー中のみ編集タブへ切り替える", () => {
      expect(shouldSwitchNodeNoteToEditForFocus(true, "preview")).toBe(true);
      expect(shouldSwitchNodeNoteToEditForFocus(true, "edit")).toBe(false);
      expect(shouldSwitchNodeNoteToEditForFocus(false, "preview")).toBe(false);
    });
  });
});