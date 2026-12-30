import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { ShareCommentComposer } from "@/components/share/ShareCommentComposer";
import { SHARE_COMMENT_MESSAGES } from "@/domain/share/shareCommentMessages";
import { SHARE_NOTIFICATION_MESSAGES } from "@/domain/share/shareNotificationMessages";
import type { ShareResult } from "@/domain/share/shareResult";

function Harness({
  mentionDisplayNames,
  onSubmit = async () => ({ ok: true, value: null }) as ShareResult<null>,
}: {
  mentionDisplayNames?: readonly string[];
  onSubmit?: (body: string) => Promise<ShareResult<null>>;
}) {
  const [value, setValue] = useState("");
  return (
    <ShareCommentComposer
      value={value}
      onChange={setValue}
      onSubmit={onSubmit}
      submitLabel={SHARE_COMMENT_MESSAGES.submit}
      disabled={false}
      ariaLabel="本文"
      mentionDisplayNames={mentionDisplayNames}
    />
  );
}

describe("ShareCommentComposer mention autocomplete", () => {
  it("候補があるとき注意文を出し、@ で候補を出しキーボードで挿入できる", async () => {
    const user = userEvent.setup();
    render(<Harness mentionDisplayNames={["山田", "佐藤"]} />);
    expect(screen.getByText(SHARE_NOTIFICATION_MESSAGES.mentionHint)).toBeInTheDocument();

    const box = screen.getByRole("textbox", { name: "本文" });
    await user.type(box, "こんにちは @山");
    const list = screen.getByRole("listbox", { name: SHARE_NOTIFICATION_MESSAGES.mentionListLabel });
    expect(box).toHaveAttribute("aria-controls", list.id);
    expect(box).not.toHaveAttribute("aria-expanded");
    expect(within(list).getByRole("option", { name: "山田" })).toBeInTheDocument();
    expect(within(list).queryByRole("option", { name: "佐藤" })).not.toBeInTheDocument();

    await user.keyboard("{ArrowDown}{Enter}");
    expect(box).toHaveValue("こんにちは @山田 ");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(box).not.toHaveAttribute("aria-controls");
    expect(box).not.toHaveAttribute("aria-expanded");
  });

  it("候補のマウス押下時に既定のフォーカス移動を止め、送信せずに押した名前を挿入する", async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn(async () => ({ ok: true as const, value: null }));
    render(<Harness mentionDisplayNames={["山田", "佐藤"]} onSubmit={onSubmit} />);
    const box = screen.getByRole("textbox", { name: "本文" });
    await user.type(box, "確認 @");
    expect(box).toHaveFocus();
    const option = screen.getByRole("option", { name: "佐藤", selected: false });

    // click を待たず、ブラウザーが blur を起こす前に挿入を完了する。
    expect(fireEvent.mouseDown(option)).toBe(false);
    expect(box).toHaveValue("確認 @佐藤 ");
    expect(box).toHaveFocus();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("候補の先頭で上矢印を押すと末尾へ移り、Enter でその名前を挿入する", async () => {
    const user = userEvent.setup();
    render(<Harness mentionDisplayNames={["山田", "佐藤", "鈴木"]} />);
    const box = screen.getByRole("textbox", { name: "本文" });
    await user.type(box, "宛先 @");
    const list = within(screen.getByRole("listbox"));
    expect(list.getAllByRole("option").map((option) => option.textContent)).toEqual(["山田", "佐藤", "鈴木"]);
    expect(list.getByRole("option", { selected: true })).toHaveTextContent(/^山田$/);

    await user.keyboard("{ArrowUp}");
    expect(list.getByRole("option", { selected: true })).toHaveTextContent(/^鈴木$/);
    await user.keyboard("{Enter}");
    expect(box).toHaveValue("宛先 @鈴木 ");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("mentionDisplayNames が無いときは注意文も候補も出さない", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.queryByText(SHARE_NOTIFICATION_MESSAGES.mentionHint)).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "本文" }), "@山");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("候補表示中の素の Enter は挿入し、Ctrl/Cmd+Enter は送信する", async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn(async () => ({ ok: true, value: null }) as ShareResult<null>);
    render(<Harness mentionDisplayNames={["山田"]} onSubmit={onSubmit} />);
    const box = screen.getByRole("textbox", { name: "本文" });
    await user.type(box, "@山");
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith("@山");
    expect(box).toHaveValue("@山");

    await user.clear(box);
    await user.type(box, "@山");
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    });
    expect(onSubmit).toHaveBeenCalledTimes(2);

    await user.clear(box);
    await user.type(box, "前 @山");
    await user.keyboard("{Enter}");
    expect(box).toHaveValue("前 @山田 ");
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });
});
