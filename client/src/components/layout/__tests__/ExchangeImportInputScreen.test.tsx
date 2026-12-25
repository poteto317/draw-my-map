import { createRef } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExchangeImportInputScreen } from "@/components/layout/ExchangeImportInputScreen";
import { formatExchangeDecodeError } from "@/domain/exchange/exchangeMessages";

type Props = Parameters<typeof ExchangeImportInputScreen>[0];

const OPML_DESCRIPTION =
  "OPML ファイル（.opml / .xml）からノードの階層を追加します。tags や座標などは取り込まれません。";

const XMIND_DESCRIPTION =
  "XMind ファイル（.xmind）からノードの階層を追加します。Zen / 2020+ の content.json 形式のみ対応です。タグ・色・アイコン・座標・関係線などは取り込まれません。";

const FREEMIND_DESCRIPTION =
  "FreeMind / Freeplane ファイル（.mm）からノードの階層を追加します。アイコン・色・タグ・座標などは取り込まれません。";

function createProps(overrides: Partial<Props> = {}): Props {
  return {
    headingId: "heading",
    entry: "opml",
    fileName: null,
    delimiter: ",",
    inputError: { sequence: 0, message: null },
    onFileLoad: jest.fn(),
    onFileBytesLoad: jest.fn(),
    onLoadError: jest.fn(),
    onDelimiterChange: jest.fn(),
    onPreview: jest.fn(),
    onCancel: jest.fn(),
    fileInputRef: createRef(),
    ...overrides,
  };
}

function fileInput() {
  return screen.getByLabelText("ファイル");
}

function alertRegion() {
  return screen.getByRole("alert");
}

function advanceFrame() {
  act(() => {
    jest.advanceTimersToNextFrame();
  });
}

describe("ExchangeImportInputScreen", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it("見出しに id を付け、OPML の説明文を表示する", () => {
    render(<ExchangeImportInputScreen {...createProps()} />);

    expect(screen.getByRole("heading", { name: "OPML ファイル" })).toHaveAttribute("id", "heading");
    expect(screen.getByText(OPML_DESCRIPTION)).toBeInTheDocument();
  });

  it("エラーの欄は最初から常設され、エラーが無いときは空", () => {
    render(<ExchangeImportInputScreen {...createProps()} />);

    const region = alertRegion();
    expect(region).toHaveAttribute("aria-live", "assertive");
    expect(region).toBeEmptyDOMElement();
  });

  it("エラーがあれば次のフレームで欄に文言を入れ、ファイル入力に aria-invalid を付ける", () => {
    const message = formatExchangeDecodeError("empty");
    const props = createProps();
    const { rerender } = render(<ExchangeImportInputScreen {...props} />);
    const region = alertRegion();

    rerender(<ExchangeImportInputScreen {...props} inputError={{ sequence: 1, message }} />);

    expect(fileInput()).toHaveAttribute("aria-invalid", "true");
    expect(region).toBeEmptyDOMElement();

    advanceFrame();

    expect(region).toHaveTextContent(message);
  });

  it("ファイルの読み込みに失敗したら onLoadError を呼ぶ", async () => {
    const onLoadError = jest.fn();
    jest.spyOn(FileReader.prototype, "readAsText").mockImplementation(function (this: FileReader) {
      act(() => {
        this.onerror?.(new ProgressEvent("error") as ProgressEvent<FileReader>);
      });
    });

    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    render(<ExchangeImportInputScreen {...createProps({ onLoadError })} />);

    const file = new File(["x"], "bad.opml", { type: "text/plain" });
    await user.upload(fileInput(), file);

    await waitFor(() =>
      expect(onLoadError).toHaveBeenCalledWith(
        formatExchangeDecodeError("読み込みに失敗しました"),
      ),
    );
  });

  it("XMind は .xmind を accept し、説明文を表示する", () => {
    render(<ExchangeImportInputScreen {...createProps({ entry: "xmind" })} />);
    expect(screen.getByRole("heading", { name: "XMind ファイル" })).toBeInTheDocument();
    expect(screen.getByText(XMIND_DESCRIPTION)).toBeInTheDocument();
    expect(fileInput()).toHaveAttribute("accept", expect.stringContaining(".xmind"));
  });

  it("FreeMind は .mm を accept し、説明文を表示する", () => {
    render(<ExchangeImportInputScreen {...createProps({ entry: "freemind" })} />);
    expect(screen.getByRole("heading", { name: "FreeMind ファイル" })).toBeInTheDocument();
    expect(screen.getByText(FREEMIND_DESCRIPTION)).toBeInTheDocument();
    expect(fileInput()).toHaveAttribute("accept", expect.stringContaining(".mm"));
  });

  it("XMind は bytes 経路で onFileBytesLoad を呼ぶ", async () => {
    const onFileLoad = jest.fn();
    const onFileBytesLoad = jest.fn();
    jest.spyOn(FileReader.prototype, "readAsArrayBuffer").mockImplementation(function (
      this: FileReader,
    ) {
      const buffer = new Uint8Array([1, 2, 3]).buffer;
      Object.defineProperty(this, "result", { value: buffer, configurable: true });
      act(() => {
        this.onload?.(new ProgressEvent("load") as ProgressEvent<FileReader>);
      });
    });

    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    render(
      <ExchangeImportInputScreen
        {...createProps({ entry: "xmind", onFileLoad, onFileBytesLoad })}
      />,
    );

    const file = new File([new Uint8Array([1, 2, 3])], "tree.xmind", {
      type: "application/vnd.xmind.workbook",
    });
    await user.upload(fileInput(), file);

    await waitFor(() =>
      expect(onFileBytesLoad).toHaveBeenCalledWith(
        "tree.xmind",
        expect.any(ArrayBuffer),
      ),
    );
    expect(onFileLoad).not.toHaveBeenCalled();
  });

  it("FreeMind は text 経路で onFileLoad を呼ぶ", async () => {
    const onFileLoad = jest.fn();
    const onFileBytesLoad = jest.fn();
    jest.spyOn(FileReader.prototype, "readAsText").mockImplementation(function (this: FileReader) {
      Object.defineProperty(this, "result", { value: "<map/>", configurable: true });
      act(() => {
        this.onload?.(new ProgressEvent("load") as ProgressEvent<FileReader>);
      });
    });

    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    render(
      <ExchangeImportInputScreen
        {...createProps({ entry: "freemind", onFileLoad, onFileBytesLoad })}
      />,
    );

    const file = new File(["<map/>"], "tree.mm", { type: "text/xml" });
    await user.upload(fileInput(), file);

    await waitFor(() => expect(onFileLoad).toHaveBeenCalledWith("tree.mm", "<map/>"));
    expect(onFileBytesLoad).not.toHaveBeenCalled();
  });

  it.each(["Enter", " "])("「プレビュー」は押し続けの %p の既定動作だけを止める（L-408）", (key) => {
    render(<ExchangeImportInputScreen {...createProps()} />);
    const preview = screen.getByRole("button", { name: "プレビュー" });

    expect(fireEvent.keyDown(preview, { key, repeat: true })).toBe(false);
    expect(fireEvent.keyDown(preview, { key })).toBe(true);
  });
});
