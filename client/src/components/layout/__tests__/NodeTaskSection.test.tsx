import { fireEvent, render, screen } from "@testing-library/react";
import { NodeTaskSection } from "@/components/layout/NodeTaskSection";
import { NODE_TAG_INPUT_MAX_LENGTH } from "@/domain/nodes/nodeTag";

it("完了・期限・担当者を入力中には書き込まず一括保存する", () => {
  const commitTask = jest.fn(() => ({ ok: true as const, changed: true }));
  render(<NodeTaskSection target={{ nodeId: 1, documentRevision: 0 }} task={{ completed: false }}
    disabled={false} commitTask={commitTask} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "完了" }));
  fireEvent.change(screen.getByLabelText("期限"), { target: { value: "2026-12-04" } });
  fireEvent.change(screen.getByLabelText("担当者"), { target: { value: "山田" } });
  fireEvent.blur(screen.getByLabelText("担当者"));
  expect(commitTask).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "タスクを保存" }));
  expect(commitTask).toHaveBeenCalledWith({ nodeId: 1, documentRevision: 0 }, { completed: false },
    { completed: true, dueDate: "2026-12-04", assignee: "山田" });
});

it("担当者入力欄に NODE_TAG_INPUT_MAX_LENGTH を付ける", () => {
  render(<NodeTaskSection target={{ nodeId: 1, documentRevision: 0 }} task={{ completed: false }}
    disabled={false} commitTask={jest.fn(() => ({ ok: true as const, changed: false }))} />);
  expect(screen.getByLabelText("担当者")).toHaveAttribute("maxLength", String(NODE_TAG_INPUT_MAX_LENGTH));
});

it("読み取り専用に切り替わると未保存の入力を破棄する", () => {
  const props = { target: { nodeId: 1, documentRevision: 0 }, task: { completed: false, assignee: "保存値" },
    commitTask: jest.fn(() => ({ ok: true as const, changed: false })) };
  const { rerender } = render(<NodeTaskSection {...props} disabled={false} />);
  fireEvent.change(screen.getByLabelText("担当者"), { target: { value: "下書き" } });
  rerender(<NodeTaskSection {...props} disabled />);
  expect(screen.getByLabelText("担当者")).toHaveValue("保存値");
  expect(screen.getByRole("button", { name: "タスクを保存" })).toBeDisabled();
  expect(props.commitTask).not.toHaveBeenCalled();
});

it("IME 変換中の送信を無視し、確定後の保存が拒否されたらキャンセルまで下書きを残す", async () => {
  const target = { nodeId: 17, documentRevision: 3 };
  const task = { completed: true, assignee: "山田" };
  const reason = "タスクが更新されたか、現在の状態では編集できません。";
  const commitTask = jest.fn(() => ({ ok: false as const, reason }));
  render(<NodeTaskSection target={target} task={task} disabled={false} commitTask={commitTask} />);
  const assignee = screen.getByLabelText<HTMLInputElement>("担当者");

  fireEvent.click(screen.getByRole("checkbox", { name: "完了" }));
  fireEvent.compositionStart(assignee);
  fireEvent.change(assignee, { target: { value: "すずき" } });
  expect(fireEvent.submit(assignee.form!)).toBe(false);
  fireEvent.change(assignee, { target: { value: "鈴木" } });
  fireEvent.compositionEnd(assignee);
  expect(commitTask).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "タスクを保存" }));
  expect(commitTask.mock.calls).toStrictEqual([[target, task, { completed: false, assignee: "鈴木" }]]);
  expect((await screen.findByRole("alert")).textContent).toBe(reason);
  expect(screen.getByLabelText("担当者")).toHaveAccessibleDescription(reason);
  expect(screen.getByLabelText("担当者")).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByLabelText("担当者")).toHaveValue("鈴木");
  expect(screen.getByRole("checkbox", { name: "完了" })).not.toBeChecked();

  fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
  expect(screen.getByLabelText("担当者")).toHaveValue("山田");
  expect(screen.getByLabelText("担当者")).toHaveAttribute("aria-invalid", "false");
  expect(screen.getByRole("checkbox", { name: "完了" })).toBeChecked();
  expect(commitTask).toHaveBeenCalledTimes(1);
});

it("タスクの解除には編集前の値を渡し、解除が反映されてから作成ボタンにフォーカスする", () => {
  const target = { nodeId: 8, documentRevision: 5 };
  const task = { completed: false, assignee: "佐藤" };
  const commitTask = jest.fn(() => ({ ok: true as const, changed: true }));
  const props = { target, disabled: false, commitTask };
  const { rerender } = render(<NodeTaskSection {...props} task={task} />);
  fireEvent.change(screen.getByLabelText("担当者"), { target: { value: "下書き" } });
  const remove = screen.getByRole("button", { name: "タスクを解除" });
  remove.focus();
  fireEvent.click(remove);

  expect(commitTask.mock.calls).toStrictEqual([[target, task, undefined]]);
  expect(remove).toHaveFocus();
  expect(screen.queryByRole("button", { name: "タスクにする" })).toBeNull();
  rerender(<NodeTaskSection {...props} task={undefined} />);
  expect(screen.getByRole("button", { name: "タスクにする" })).toHaveFocus();
  expect(commitTask).toHaveBeenCalledTimes(1);
});

it.each([[{ isComposing: true }], [{ keyCode: 229 }], [{ repeat: true }]])(
  "IME の変換中・押し続けの Enter（%o）では保存しない（L-474・L-408）",
  (init) => {
    render(<NodeTaskSection target={{ nodeId: 1, documentRevision: 0 }} task={{ completed: false }}
      disabled={false} commitTask={jest.fn(() => ({ ok: true as const, changed: true }))} />);
    const assignee = screen.getByLabelText("担当者");

    // 既定動作（フォームの送信）が止まれば保存されない
    expect(fireEvent.keyDown(assignee, { key: "Enter", ...init })).toBe(false);
    expect(fireEvent.keyDown(assignee, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(assignee, { key: "a", ...init })).toBe(true);
  },
);
