import { renderToStaticMarkup } from "react-dom/server";
import { useSession } from "next-auth/react";
import RootLayout from "@/app/layout";
import { AuthSessionProvider } from "@/components/auth/AuthSessionProvider";

jest.mock("next/font/google", () => ({
  Geist: () => ({ variable: "geist-sans-test" }),
  Geist_Mono: () => ({ variable: "geist-mono-test" }),
}));

function SessionStatus() {
  const { status } = useSession();
  return <main>{status}</main>;
}

it("認証プロバイダーが初回描画の子要素へセッションコンテキストを供給する", () => {
  expect(renderToStaticMarkup(
    <AuthSessionProvider><SessionStatus /></AuthSessionProvider>,
  )).toBe("<main>unauthenticated</main>");
});

it("ルートレイアウトがフォントと認証コンテキストを子ページに適用する", () => {
  const html = renderToStaticMarkup(<RootLayout><SessionStatus /></RootLayout>);
  const document = new DOMParser().parseFromString(html, "text/html");

  expect(document.documentElement.lang).toBe("en");
  expect([...document.body.classList]).toEqual(["geist-sans-test", "geist-mono-test", "antialiased"]);
  expect(document.querySelector("main")?.textContent).toBe("unauthenticated");
});
