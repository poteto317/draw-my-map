import { createCollabJoinStorageSession } from "./createCollabJoinStorageSession";

describe("createCollabJoinStorageSession", () => {
  it("同じトークンでも書き込みと rebase を他の参加者や localStorage に反映しない", () => {
    const before = { ...localStorage };
    const session = createCollabJoinStorageSession("shared-token");
    const peer = createCollabJoinStorageSession("shared-token");
    const initial = session.readBody();
    expect(initial).toEqual({ ok: true, value: expect.any(String) });
    if (!initial.ok || !initial.value) throw new Error("初期本文がない");
    expect(JSON.parse(initial.value)).toEqual({ version: 3, layoutMode: "manual", nodes: [] });

    expect(session.writeBody('{"name":"edited"}')).toEqual({ status: "saved" });
    expect(session.readBody()).toEqual({ ok: true, value: '{"name":"edited"}' });
    expect(peer.readBody()).toEqual(initial);
    expect({ ...localStorage }).toEqual(before);

    session.rebaseSnapshot?.('{"name":"synced"}');
    expect(session.readBody()).toEqual({ ok: true, value: '{"name":"synced"}' });
    expect(peer.readBody()).toEqual(initial);
    expect({ ...localStorage }).toEqual(before);
  });

  it("登録順で最初のバックアップを読み、解除すると次の登録に切り替える", () => {
    const session = createCollabJoinStorageSession("shared-token");
    const first = { json: "{}", hydrated: true, restoreOrigin: null, hasSavedBodyThisMount: false };
    const second = { ...first, json: '{"name":"next"}' };
    expect(session.readBackupSnapshot()).toBeNull();
    const removeFirst = session.registerBackupSnapshot(() => first);
    const removeSecond = session.registerBackupSnapshot(() => second);
    expect(session.readBackupSnapshot()).toEqual(first);
    removeFirst();
    expect(session.readBackupSnapshot()).toEqual(second);
    removeSecond();
    expect(session.readBackupSnapshot()).toBeNull();
  });
});
