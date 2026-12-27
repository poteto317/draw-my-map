import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSingleInputAttributeForm } from "@/components/layout/useSingleInputAttributeForm";

type Input = Parameters<typeof useSingleInputAttributeForm<"duplicate">>[0];

function Harness(props: Partial<Input>) {
  const { inputRef, input, error, handleInputChange, handleSubmit, handleRemove } =
    useSingleInputAttributeForm<"duplicate">({
      nodeId: 1,
      documentRevision: 0,
      onAdd: () => ({ ok: true }),
      onRemove: () => true,
      formatFailure: (reason) => `失敗: ${reason}`,
      ...props,
    });
  return (
    <form onSubmit={handleSubmit}>
      <input aria-label="値" ref={inputRef} value={input} onChange={handleInputChange} />
      <button type="submit">追加</button>
      <button type="button" onClick={() => handleRemove("古い値")}>削除</button>
      {error !== null && <p role="alert">{error}</p>}
    </form>
  );
}

const field = () => screen.getByRole("textbox", { name: "値" });
const addButton = () => screen.getByRole("button", { name: "追加" });
const removeButton = () => screen.getByRole("button", { name: "削除" });
const fail = () => ({ ok: false, reason: "duplicate" }) as const;

describe("useSingleInputAttributeForm", () => {
  it("追加に成功すると下書きを消して入力欄へフォーカスし、失敗すると文言を出して下書きとフォーカスを変えない", async () => {
    const user = userEvent.setup();
    const onAdd = jest.fn()
      .mockReturnValueOnce({ ok: false, reason: "duplicate" })
      .mockReturnValueOnce({ ok: true });
    render(<Harness onAdd={onAdd} />);
    await user.type(field(), "新しい値");

    await user.click(addButton());
    expect(onAdd).toHaveBeenLastCalledWith(1, "新しい値");
    expect(screen.getByRole("alert")).toHaveTextContent("失敗: duplicate");
    expect(field()).toHaveValue("新しい値");
    expect(addButton()).toHaveFocus();

    await user.click(addButton());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(field()).toHaveValue("");
    expect(field()).toHaveFocus();
  });

  it.each<[string, Partial<Input>, string]>([
    ["空白だけの入力", {}, "   "],
    ["ノードが無いとき", { nodeId: null }, "新しい値"],
  ])("%sでは、追加を呼ばない", async (_name, props, value) => {
    const user = userEvent.setup();
    const onAdd = jest.fn(() => ({ ok: true as const }));
    render(<Harness {...props} onAdd={onAdd} />);
    await user.type(field(), value);

    await user.click(addButton());

    expect(onAdd).not.toHaveBeenCalled();
    expect(field()).toHaveValue(value);
  });

  it("`empty` の失敗では、文言を出さず下書きを残す", async () => {
    const user = userEvent.setup();
    render(<Harness onAdd={() => ({ ok: false, reason: "empty" })} />);
    await user.type(field(), "新しい値");

    await user.click(addButton());

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(field()).toHaveValue("新しい値");
  });

  it("入力を変えると、エラーを消す", async () => {
    const user = userEvent.setup();
    render(<Harness onAdd={fail} />);
    await user.type(field(), "新しい値{Enter}");
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await user.type(field(), "2");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(field()).toHaveValue("新しい値2");
  });

  it("削除に失敗したら、エラーを残して入力欄へフォーカスする", async () => {
    const user = userEvent.setup();
    const onRemove = jest.fn(() => false);
    render(<Harness onAdd={fail} onRemove={onRemove} />);
    await user.type(field(), "新しい値{Enter}");

    await user.click(removeButton());

    expect(onRemove).toHaveBeenCalledWith(1, "古い値");
    expect(screen.getByRole("alert")).toHaveTextContent("失敗: duplicate");
    expect(field()).toHaveFocus();
  });

  it("ノードが無いときの削除では、何も呼ばずフォーカスも移さない", async () => {
    const user = userEvent.setup();
    const onRemove = jest.fn(() => true);
    render(<Harness nodeId={null} onRemove={onRemove} />);

    await user.click(removeButton());

    expect(onRemove).not.toHaveBeenCalled();
    expect(removeButton()).toHaveFocus();
  });

  it("世代が変わると、下書きとエラーを消し、入力欄は同じ要素のまま", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Harness onAdd={fail} />);
    await user.type(field(), "新しい値{Enter}");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    const before = field();

    rerender(<Harness onAdd={fail} documentRevision={1} />);

    expect(field()).toBe(before);
    expect(field()).toHaveValue("");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
