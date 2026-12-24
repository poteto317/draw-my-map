import { downloadBlob } from "@/services/download/downloadBlob";

const originalCreateObjectUrl = URL.createObjectURL;
const originalRevokeObjectUrl = URL.revokeObjectURL;

describe("downloadBlob", () => {
  afterEach(() => {
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: originalCreateObjectUrl,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: originalRevokeObjectUrl,
    });
    jest.restoreAllMocks();
  });

  it("Blobを指定したファイル名でダウンロードしてURLを解放する", () => {
    const createObjectURL = jest.fn(() => "blob:download");
    const revokeObjectURL = jest.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL,
    });
    const click = jest.spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    const blob = new Blob(["<svg />"], { type: "image/svg+xml" });

    downloadBlob(blob, "draw-my-map-20260920-123456.svg");

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(click).toHaveBeenCalledTimes(1);
    const anchor = click.mock.instances[0] as unknown as HTMLAnchorElement;
    expect(anchor.href).toBe("blob:download");
    expect(anchor.download).toBe("draw-my-map-20260920-123456.svg");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:download");
  });

  it("URLの作成、クリック、URLの解放の順に行う", () => {
    const events: string[] = [];
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: jest.fn(() => {
        events.push("create");
        return "blob:download";
      }),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: jest.fn(() => { events.push("revoke"); }),
    });
    jest.spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => { events.push("click"); });

    downloadBlob(new Blob(), "map.svg");

    expect(events).toEqual(["create", "click", "revoke"]);
  });

  it("クリックが失敗してもobject URLを解放し、例外を呼び出し元へ伝える", () => {
    const revokeObjectURL = jest.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: jest.fn(() => "blob:download"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL,
    });
    jest.spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {
        throw new Error("download failed");
      });

    expect(() => downloadBlob(new Blob(), "map.svg")).toThrow("download failed");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:download");
  });
});
