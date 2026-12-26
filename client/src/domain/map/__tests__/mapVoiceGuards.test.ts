import {
  MAP_VOICE_MESSAGES,
  resolveVoiceStartBlocked,
  voiceStartBlockedMessage,
  isVoiceStructureEditBlocked,
  resolveVoiceExclusiveStopRequested,
  resolveVoiceInputControlDisabled,
} from "@/domain/map/mapVoiceGuards";
import { nodesSelection } from "@/domain/map/mapCanvasSelectionGuards";
import { groupSelection, relationSelection } from "@/testing/mapCanvasSelections";

const base = {
  listening: false,
  speechSupported: true,
  isProtectedMode: false,
  hasConflict: false,
  isExternallyDeleted: false,
  learningActive: false,
  playingPresentation: false,
  modalBlockingVoiceStart: false,
  canvasSelection: nodesSelection([]),
  relationPartnerOpen: false,
};

describe("mapVoiceGuards", () => {
  it("Web Speech もサーバー STT も不可のとき拒否", () => {
    expect(resolveVoiceStartBlocked({ ...base, speechSupported: false })).toBe("unsupported");
    expect(voiceStartBlockedMessage("unsupported")).toBe(MAP_VOICE_MESSAGES.unsupported);
  });

  it("inventory 代表の開始拒否と日本語 reason", () => {
    expect(resolveVoiceStartBlocked({ ...base, isProtectedMode: true })).toBe("protected");
    expect(resolveVoiceStartBlocked({ ...base, hasConflict: true })).toBe("conflict");
    expect(resolveVoiceStartBlocked({ ...base, isExternallyDeleted: true })).toBe("externally-deleted");
    expect(resolveVoiceStartBlocked({ ...base, learningActive: true })).toBe("learning");
    expect(resolveVoiceStartBlocked({ ...base, playingPresentation: true })).toBe("presentation");
    expect(resolveVoiceStartBlocked({ ...base, modalBlockingVoiceStart: true })).toBe("dialog-open");
    expect(resolveVoiceStartBlocked({ ...base, canvasSelection: relationSelection(1) })).toBe("canvas-selection");
    expect(resolveVoiceStartBlocked({ ...base, canvasSelection: groupSelection(2) })).toBe("canvas-selection");
    expect(resolveVoiceStartBlocked({ ...base, relationPartnerOpen: true })).toBe("relation-partner");
    expect(voiceStartBlockedMessage("protected")).toBe(MAP_VOICE_MESSAGES.protected);
    expect(voiceStartBlockedMessage("dialog-open")).toBe(MAP_VOICE_MESSAGES.dialogOpen);
  });

  it("listening 中の再開始はブロック理由に含めない（no-op 側）", () => {
    expect(resolveVoiceStartBlocked({ ...base, listening: true, isProtectedMode: true })).toBe(null);
  });

  it("listening 中は構造編集を塞ぐ", () => {
    expect(isVoiceStructureEditBlocked(true)).toBe(true);
    expect(isVoiceStructureEditBlocked(false)).toBe(false);
  });

  it("メモ追記用の notice 文言", () => {
    expect(MAP_VOICE_MESSAGES.memoNeedsSingleSelection).toBe(
      "メモに追記するにはノードを 1 つ選んでください",
    );
    expect(MAP_VOICE_MESSAGES.memoEditorFocused).toBe(
      "メモ編集中は音声からの追記ができません",
    );
    expect(MAP_VOICE_MESSAGES.memoTooLong).toBe(
      "メモが長すぎるため追記できませんでした",
    );
    expect(MAP_VOICE_MESSAGES.memoAppendFailed).toBe("メモに追記できませんでした");
  });

  it("音声トグル disabled は listening 中 false、それ以外は start/collab 理由で true", () => {
    expect(resolveVoiceInputControlDisabled({
      listening: true,
      voiceStartDisabledReason: "blocked",
      collabVoiceBlocked: null,
    })).toBe(false);
    expect(resolveVoiceInputControlDisabled({
      listening: false,
      voiceStartDisabledReason: null,
      collabVoiceBlocked: null,
    })).toBe(false);
    expect(resolveVoiceInputControlDisabled({
      listening: false,
      voiceStartDisabledReason: "blocked",
      collabVoiceBlocked: null,
    })).toBe(true);
    expect(resolveVoiceInputControlDisabled({
      listening: false,
      voiceStartDisabledReason: null,
      collabVoiceBlocked: "collab",
    })).toBe(true);
  });

  it("排他停止はモーダル・学習・プレゼンのいずれかで真", () => {
    expect(resolveVoiceExclusiveStopRequested({
      modalBlockingVoiceStart: false,
      learningActive: false,
      playingPresentation: false,
    })).toBe(false);
    expect(resolveVoiceExclusiveStopRequested({
      modalBlockingVoiceStart: true,
      learningActive: false,
      playingPresentation: false,
    })).toBe(true);
  });
});