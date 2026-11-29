import { createRef, type ComponentProps } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { VoiceInputControl } from "@/components/layout/VoiceInputControl";

function renderControl(
  overrides: Partial<ComponentProps<typeof VoiceInputControl>> = {},
) {
  const onVoiceToggle = jest.fn();
  const onVoiceDestinationChange = jest.fn();
  const buttonRef = createRef<HTMLButtonElement>();
  const props: ComponentProps<typeof VoiceInputControl> = {
    voiceListening: false,
    interimTranscript: "",
    onVoiceToggle,
    disabled: false,
    isNarrowViewport: false,
    userChoseMapOnNarrow: false,
    voiceDestination: "node",
    onVoiceDestinationChange,
    buttonRef,
    ...overrides,
  };
  render(<VoiceInputControl {...props} />);
  const host = screen.getByTestId("voice-input-control-host");
  return {
    host,
    onVoiceToggle,
    onVoiceDestinationChange,
    button: within(host).getByRole("button"),
    select: within(host).getByRole("combobox", { name: "取り込み先" }),
    buttonRef,
  };
}

describe("VoiceInputControl", () => {
  it("取り込み先セレクトを voice-input-control-host 配下に表示する", () => {
    const { host, select } = renderControl();
    expect(within(host).getByText("取り込み先")).toBeInTheDocument();
    expect(select).toBeInTheDocument();
    expect(select).toHaveValue("node");
  });

  it("セレクト変更で onVoiceDestinationChange を呼ぶ", async () => {
    const user = userEvent.setup();
    const { select, onVoiceDestinationChange } = renderControl();

    await user.selectOptions(select, "memo");
    expect(onVoiceDestinationChange).toHaveBeenCalledWith("memo");
  });

  it("disabled かつ非 listening のときボタンとセレクトを無効にする", () => {
    const { button, select } = renderControl({ disabled: true, voiceListening: false });
    expect(button).toBeDisabled();
    expect(select).toBeDisabled();
  });

  it("listening 中は disabled でもセレクトを変更できる", async () => {
    const user = userEvent.setup();
    const { select, onVoiceDestinationChange } = renderControl({
      disabled: true,
      voiceListening: true,
    });
    expect(select).not.toBeDisabled();
    await user.selectOptions(select, "memo");
    expect(onVoiceDestinationChange).toHaveBeenCalledWith("memo");
  });
});