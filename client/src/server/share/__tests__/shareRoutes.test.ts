/** @jest-environment node */

import { createShareApiDepsFromEnv, notConfiguredResponse } from "../createShareApiDeps";
import type { ShareApiDeps } from "../handleShareApi";
import { shareMutationWithParams, shareRead, shareReadWithParams } from "../shareRoutes";

jest.mock("../createShareApiDeps", () => ({
  createShareApiDepsFromEnv: jest.fn(),
  notConfiguredResponse: jest.fn(),
}));

const createDeps = jest.mocked(createShareApiDepsFromEnv);
const url = "https://example.org/share";
const deps = {} as ShareApiDeps;
const params = jest.fn(async () => ({ id: "map" }));
const context = { get params() { return params(); } };
const response = new Response();
const handle = jest.fn(async () => response);

beforeEach(() => {
  jest.clearAllMocks();
  createDeps.mockReturnValue(deps);
});

it.each([
  ["cross-site", "application/json", 403],
  ["same-origin", "text/plain", 415],
] as const)("変更の検査で %s %s を拒否すると後続処理を省く", async (site, type, status) => {
  const request = new Request(url, {
    method: "POST",
    headers: { "sec-fetch-site": site, "content-type": type },
  });
  const route = shareMutationWithParams<{ id: string }>(handle);
  expect((await route(request, context)).status).toBe(status);
  expect(createDeps).not.toHaveBeenCalled();
  expect(params).not.toHaveBeenCalled();
  expect(handle).not.toHaveBeenCalled();
});

it("未設定なら params を参照せず既存の応答を返す", async () => {
  createDeps.mockReturnValue(null);
  const unavailable = new Response(null, { status: 503 });
  jest.mocked(notConfiguredResponse).mockReturnValue(unavailable);
  const route = shareReadWithParams<{ id: string }>(handle);
  expect(await route(new Request(url), context)).toBe(unavailable);
  expect(params).not.toHaveBeenCalled();
  expect(handle).not.toHaveBeenCalled();
});

it("検査で再生成したリクエストで依存を作り、params 解決後に渡す", async () => {
  const incoming = new Request(url, {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin" },
    body: new Uint8Array(),
  });
  const route = shareMutationWithParams<{ id: string }>(handle);
  expect(await route(incoming, context)).toBe(response);
  const checked = createDeps.mock.calls[0][1];
  expect(checked).toBeInstanceOf(Request);
  expect(checked).not.toBe(incoming);
  expect(createDeps.mock.invocationCallOrder[0]).toBeLessThan(params.mock.invocationCallOrder[0]);
  expect(handle).toHaveBeenCalledWith(checked, deps, { id: "map" });
});

it("params のない読み取りでは検査を省き毎回依存を作る", async () => {
  const route = shareRead(handle);
  for (const request of [new Request(url), new Request(url)]) {
    expect(await route(request)).toBe(response);
    expect(createDeps).toHaveBeenLastCalledWith(process.env, request);
    expect(handle).toHaveBeenLastCalledWith(request, deps);
  }
  expect(createDeps).toHaveBeenCalledTimes(2);
});
