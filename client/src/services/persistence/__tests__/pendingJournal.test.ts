import { BRANCH_MOVE_JOURNAL_KEY } from "@/services/persistence/branchMoveJournal";
import { LIBRARY_RESTORE_JOURNAL_KEY } from "@/services/persistence/libraryRestoreJournal";
import { hasActiveJournal, hasPendingJournal } from "@/services/persistence/pendingJournal";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";

const JOURNAL_KEYS = [BRANCH_MOVE_JOURNAL_KEY, LIBRARY_RESTORE_JOURNAL_KEY];

describe("hasPendingJournal", () => {
  it("枝の移動、ライブラリの追加復元の順に読み、どちらも無ければ false を返す", () => {
    const { storage, operations } = createRecordingStorage({ initial: { other: "value" } });
    const getItem = jest.spyOn(storage, "getItem");

    expect(hasPendingJournal(storage)).toBe(false);
    expect(getItem.mock.calls).toEqual([[BRANCH_MOVE_JOURNAL_KEY], [LIBRARY_RESTORE_JOURNAL_KEY]]);
    expect(operations).toEqual([]);
  });

  it.each(JOURNAL_KEYS)("%s が残っていれば、空の文字列でも true を返す", (key) => {
    expect(hasPendingJournal(createRecordingStorage({ initial: { [key]: "" } }).storage)).toBe(true);
  });

  it.each(JOURNAL_KEYS)("%s の読み取りの例外をそのまま投げる", (failedKey) => {
    const { storage } = createRecordingStorage();
    const error = new DOMException("blocked", "SecurityError");
    jest.spyOn(storage, "getItem").mockImplementation((key) => {
      if (key === failedKey) throw error;
      return null;
    });

    let thrown: unknown = null;
    try {
      hasPendingJournal(storage);
    } catch (caught) {
      thrown = caught;
    }
    expect(thrown).toBe(error);
  });
});

describe("hasActiveJournal", () => {
  it("枝移動または復元ジャーナルが存在する場合と読取失敗時は true を返す", () => {
    expect(hasActiveJournal(createRecordingStorage().storage)).toBe(false);
    expect(
      hasActiveJournal(
        createRecordingStorage({ initial: { [BRANCH_MOVE_JOURNAL_KEY]: "{}" } }).storage,
      ),
    ).toBe(true);
    expect(
      hasActiveJournal(
        createRecordingStorage({ initial: { [LIBRARY_RESTORE_JOURNAL_KEY]: "{}" } }).storage,
      ),
    ).toBe(true);
    expect(hasActiveJournal(createRecordingStorage({ failGetItem: true }).storage)).toBe(true);
  });
});
