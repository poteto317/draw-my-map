import { act, renderHook, waitFor } from "@testing-library/react";
import { collabDocumentSessionImporter, useMapEditorCollab } from "../useMapEditorCollab";

afterEach(() => jest.restoreAllMocks());

test("旧マップの import 待ちでも新しいトークンで自動参加し、旧処理の完了で排他を解除しない", async () => {
  const value = { sessionId: "s", ticket: "t", wsUrl: "url", participantAdded: true };
  const api = {
    startSession: jest.fn(),
    joinSession: jest.fn().mockResolvedValue({ ok: true, value }),
    endSession: jest.fn(),
    leaveSession: jest.fn().mockResolvedValue({ ok: true }),
    getSession: jest.fn(),
    reissueTicket: jest.fn(),
  };
  const rejectImports: Array<(reason: Error) => void> = [];
  const load = jest.spyOn(collabDocumentSessionImporter, "load").mockImplementation(
    () => new Promise((_, reject) => rejectImports.push(reject)),
  );
  const { result, rerender } = renderHook((mapId: string) => useMapEditorCollab({
    mapId,
    api,
    joinToken: mapId,
    shareSession: { userId: "u", email: "a@example.org", displayName: null },
    viewportFrameStore: { subscribe: jest.fn() },
    getDocumentJson: () => "{}",
    getSharedMapId: () => null,
    getStartGuard: () => ({
      isProtectedMode: false,
      learningActive: false,
      playingPresentation: false,
      voiceListening: false,
      hasMapConflict: false,
      isMapExternallyDeleted: false,
    }),
  }), { initialProps: "old" });
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  rerender("new");
  expect(api.joinSession).toHaveBeenLastCalledWith({ token: "new" });
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  await act(async () => rejectImports[0](new Error()));
  expect(api.leaveSession).not.toHaveBeenCalled();
  expect(await result.current.onRetryCollab()).toEqual({ ok: false, reason: "busy" });
  await act(async () => rejectImports[1](new Error()));
  expect(api.leaveSession).toHaveBeenCalledTimes(1);
});
