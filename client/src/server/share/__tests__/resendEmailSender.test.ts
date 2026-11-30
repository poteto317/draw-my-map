/** @jest-environment node */

import { createResendEmailSender } from "@/server/share/resendEmailSender";

describe("createResendEmailSender", () => {
  it("2xx なら { ok: true } を返し Resend API に正しい body を送る", async () => {
    const calls: Array<{ url: string; method?: string; headers: HeadersInit | undefined; body: string }> =
      [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method,
        headers: init?.headers,
        body: String(init?.body),
      });
      return new Response(JSON.stringify({ id: "msg_1" }), { status: 200 });
    };

    const sender = createResendEmailSender({
      apiKey: "re_test",
      from: "notify@example.com",
      fetchImpl,
    });
    const result = await sender.send({
      to: "user@example.com",
      subject: "返信がありました",
      text: "要約テキスト",
    });

    expect(result).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.resend.com/emails");
    expect(calls[0]?.method).toBe("POST");
    const headers = new Headers(calls[0]?.headers);
    expect(headers.get("Authorization")).toBe("Bearer re_test");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({
      from: "notify@example.com",
      to: "user@example.com",
      subject: "返信がありました",
      text: "要約テキスト",
    });
  });

  it("401 など非 2xx なら throw せず { ok: false }", async () => {
    const sender = createResendEmailSender({
      apiKey: "re_test",
      from: "notify@example.com",
      fetchImpl: async () => new Response("Unauthorized", { status: 401 }),
    });
    await expect(
      sender.send({ to: "user@example.com", subject: "s", text: "t" }),
    ).resolves.toEqual({ ok: false, reason: expect.any(String) });
  });

  it("ネットワーク失敗でも throw せず { ok: false }", async () => {
    const sender = createResendEmailSender({
      apiKey: "re_test",
      from: "notify@example.com",
      fetchImpl: async () => {
        throw new Error("network down");
      },
    });
    await expect(
      sender.send({ to: "user@example.com", subject: "s", text: "t" }),
    ).resolves.toEqual({ ok: false, reason: expect.any(String) });
  });

  it("未設定（apiKey/from 空、または enabled===false）はネットワークせず { ok: true }", async () => {
    const fetchImpl = jest.fn() as jest.MockedFunction<typeof fetch>;

    for (const options of [
      { apiKey: "", from: "notify@example.com", fetchImpl },
      { apiKey: "re_test", from: "", fetchImpl },
      { apiKey: "re_test", from: "notify@example.com", enabled: false as const, fetchImpl },
    ]) {
      fetchImpl.mockClear();
      const sender = createResendEmailSender(options);
      await expect(
        sender.send({ to: "user@example.com", subject: "s", text: "t" }),
      ).resolves.toEqual({ ok: true });
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  });
});
