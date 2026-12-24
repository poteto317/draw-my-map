/** @jest-environment node */

import { readCollabEnvConfig, type CollabEnvConfig } from "../collabConfig";
import {
  collabMutation,
  collabSessionMutation,
  collabSessionRead,
  collabWorkerCallback,
} from "../collabRoutes";
import { createCollabApiDepsFromEnv, notConfiguredResponse } from "../createCollabApiDeps";
import type { CollabApiDeps } from "../handleCollabApi";

jest.mock("../createCollabApiDeps", () => ({
  createCollabApiDepsFromEnv: jest.fn(),
  notConfiguredResponse: jest.fn(),
}));
jest.mock("../collabConfig", () => ({ readCollabEnvConfig: jest.fn() }));

const createDeps = jest.mocked(createCollabApiDepsFromEnv);
const readConfig = jest.mocked(readCollabEnvConfig);
const url = "https://example.org/collab";
const deps = { wsOrigin: "https://collab.example.org" } as CollabApiDeps;
const params = jest.fn(async () => ({ id: "session-1" }));
const context = { get params() { return params(); } };
const response = new Response();
const unavailable = new Response(null, { status: 503 });
const handle = jest.fn(async () => response);

function post(type?: string, site = "same-origin"): Request {
  return new Request(url, {
    method: "POST",
    headers: { "sec-fetch-site": site, ...(type ? { "content-type": type } : {}) },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  createDeps.mockReturnValue(deps);
  readConfig.mockReturnValue({ serviceSecret: "service-secret" } as CollabEnvConfig);
  jest.mocked(notConfiguredResponse).mockReturnValue(unavailable);
});

const mutations = [
  ["collabMutation", collabMutation(handle), "application/json", "application/octet-stream"],
  ["collabSessionMutation", collabSessionMutation(handle), "application/json", "application/octet-stream"],
  ["collabSessionMutation（binary）", collabSessionMutation(handle, { binary: true }), "application/octet-stream", "application/json"],
] as const;

describe.each(mutations)("%s", (_name, route, accepted, rejected) => {
  it.each([
    ["別の送信元", post(accepted, "cross-site"), 403],
    ["形式違い", post(rejected), 415],
  ] as const)("%sを拒否すると後続処理を省く", async (_case, request, status) => {
    expect((await route(request, context)).status).toBe(status);
    expect(createDeps).not.toHaveBeenCalled();
    expect(params).not.toHaveBeenCalled();
    expect(handle).not.toHaveBeenCalled();
  });

  it("対応する形式を受け付ける", async () => {
    expect(await route(post(accepted), context)).toBe(response);
    expect(handle).toHaveBeenCalledTimes(1);
  });
});

it.each([
  ["collabSessionRead", collabSessionRead(handle)],
  ["collabMutation", collabMutation(handle)],
  ["collabSessionMutation", collabSessionMutation(handle)],
  ["collabWorkerCallback", collabWorkerCallback(handle)],
] as const)("%s は未設定なら params を参照せず既存の応答を返す", async (_name, route) => {
  createDeps.mockReturnValue(null);
  expect(await route(post(), context)).toBe(unavailable);
  expect(createDeps).toHaveBeenCalledTimes(1);
  expect(params).not.toHaveBeenCalled();
  expect(handle).not.toHaveBeenCalled();
});

it.each([
  ["collabMutation", collabMutation(handle), []],
  ["collabSessionMutation", collabSessionMutation(handle), ["session-1"]],
] as const)("%s は検査で再生成したリクエストを渡す", async (_name, route, ids) => {
  const incoming = new Request(url, {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin" },
    body: new Uint8Array(),
  });
  expect(await route(incoming, context)).toBe(response);
  const [checked] = handle.mock.calls[0] as unknown[];
  expect(checked).toBeInstanceOf(Request);
  expect(checked).not.toBe(incoming);
  expect(handle).toHaveBeenCalledWith(checked, ...ids, deps);
});

it.each([
  ["collabSessionRead", collabSessionRead(handle)],
  ["collabSessionMutation", collabSessionMutation(handle)],
] as const)("%s は依存を作ってから params を解決する", async (_name, route) => {
  await route(post(), context);
  expect(createDeps.mock.invocationCallOrder[0]).toBeLessThan(params.mock.invocationCallOrder[0]);
});

it("読み取りでは検査を省き、毎回依存を作る", async () => {
  const route = collabSessionRead(handle);
  for (const request of [new Request(url), new Request(url)]) {
    expect(await route(request, context)).toBe(response);
    expect(createDeps).toHaveBeenLastCalledWith(process.env);
    expect(handle).toHaveBeenLastCalledWith(request, "session-1", deps);
  }
  expect(createDeps).toHaveBeenCalledTimes(2);
});

describe("collabWorkerCallback", () => {
  it.each([
    ["設定が無い", null],
    ["サービス用の秘密が無い", { serviceSecret: null } as CollabEnvConfig],
  ])("%sなら依存を作らず既存の応答を返す", async (_case, config) => {
    readConfig.mockReturnValue(config);
    expect(await collabWorkerCallback(handle)(post())).toBe(unavailable);
    expect(createDeps).not.toHaveBeenCalled();
    expect(handle).not.toHaveBeenCalled();
  });

  it("送信元と形式を検査せず、サービス用の秘密を足して渡す", async () => {
    const request = post("application/octet-stream", "cross-site");
    expect(await collabWorkerCallback(handle)(request)).toBe(response);
    expect(handle).toHaveBeenCalledWith(request, { ...deps, serviceSecret: "service-secret" });
  });
});
