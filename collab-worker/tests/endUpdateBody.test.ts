import { jest } from "@jest/globals";
import { readEndUpdate } from "../src/endUpdateBody";

function streamRequest(body: ReadableStream<Uint8Array>) {
  const init = { method: "POST", body, duplex: "half" };
  return new Request("https://example.com/export", init);
}

describe("readEndUpdate", () => {
  it("途中で読み取りに失敗すると部分的な本文を返さず 400 にする", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Uint8Array.of(1));
      },
      pull() {
        throw new Error("disconnected");
      },
    });
    await expect(readEndUpdate(streamRequest(body), 3)).resolves.toEqual({ status: 400 });
  });

  it("累計が上限ちょうどならチャンクを順に結合する", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Uint8Array.of(1, 2));
        controller.enqueue(Uint8Array.of(3));
        controller.close();
      },
    });
    await expect(readEndUpdate(streamRequest(body), 3)).resolves.toEqual({
      status: 200,
      update: Uint8Array.of(1, 2, 3),
    });
  });

  it("累計が上限を超えれば cancel が失敗しても 413 にする", async () => {
    const cancel = jest.fn(async () => {
      throw new Error("cancel failed");
    });
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Uint8Array.of(1, 2));
        controller.enqueue(Uint8Array.of(3, 4));
      },
      cancel,
    });
    await expect(readEndUpdate(streamRequest(body), 3)).resolves.toEqual({ status: 413 });
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
