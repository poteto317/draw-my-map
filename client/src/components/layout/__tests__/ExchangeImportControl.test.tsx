import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExchangeImportControl } from "@/components/layout/ExchangeImportControl";

function renderControl(onOpen = jest.fn()) {
  const opmlRef = createRef<HTMLButtonElement>();
  const csvRef = createRef<HTMLButtonElement>();
  const xmindRef = createRef<HTMLButtonElement>();
  const freemindRef = createRef<HTMLButtonElement>();
  render(
    <ExchangeImportControl
      opmlExpanded={false}
      csvExpanded={false}
      xmindExpanded={false}
      freemindExpanded={false}
      onOpen={onOpen}
      opmlButtonRef={opmlRef}
      csvButtonRef={csvRef}
      xmindButtonRef={xmindRef}
      freemindButtonRef={freemindRef}
    />,
  );
  return {
    onOpen,
    opml: screen.getByRole("button", { name: "OPML取り込み" }),
    csv: screen.getByRole("button", { name: "CSV/TSV取り込み" }),
    xmind: screen.getByRole("button", { name: "XMind取り込み" }),
    freemind: screen.getByRole("button", { name: "FreeMind取り込み" }),
  };
}

describe("ExchangeImportControl", () => {
  it("4つの取り込みボタンを表示し、いずれも有効", () => {
    const { opml, csv, xmind, freemind } = renderControl();
    expect(opml).toBeEnabled();
    expect(csv).toBeEnabled();
    expect(xmind).toBeEnabled();
    expect(freemind).toBeEnabled();
    expect(opml).toHaveAttribute("aria-haspopup", "dialog");
    expect(xmind).toHaveAttribute("aria-haspopup", "dialog");
  });

  it("OPML クリックで onOpen('opml')", async () => {
    const user = userEvent.setup();
    const { onOpen, opml } = renderControl();
    await user.click(opml);
    expect(onOpen).toHaveBeenCalledWith("opml");
  });

  it("CSV クリックで onOpen('csv-tsv')", async () => {
    const user = userEvent.setup();
    const { onOpen, csv } = renderControl();
    await user.click(csv);
    expect(onOpen).toHaveBeenCalledWith("csv-tsv");
  });

  it("XMind クリックで onOpen('xmind')", async () => {
    const user = userEvent.setup();
    const { onOpen, xmind } = renderControl();
    await user.click(xmind);
    expect(onOpen).toHaveBeenCalledWith("xmind");
  });

  it("FreeMind クリックで onOpen('freemind')", async () => {
    const user = userEvent.setup();
    const { onOpen, freemind } = renderControl();
    await user.click(freemind);
    expect(onOpen).toHaveBeenCalledWith("freemind");
  });

  it("repeat Enter は preventDefault", () => {
    const { opml } = renderControl();
    expect(fireEvent.keyDown(opml, { key: "Enter", repeat: true })).toBe(false);
  });

  it.each(["opml", "csv", "xmind", "freemind"] as const)(
    "%s のボタンは押し続けの Enter・Space の既定動作だけを止める（L-408）",
    (name) => {
      const button = renderControl()[name];
      for (const key of ["Enter", " "]) {
        expect(fireEvent.keyDown(button, { key, repeat: true })).toBe(false);
        expect(fireEvent.keyDown(button, { key })).toBe(true);
      }
    },
  );
});
