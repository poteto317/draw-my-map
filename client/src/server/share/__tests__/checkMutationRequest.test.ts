/** @jest-environment node */
import { checkMutationRequest } from "@/server/checkMutationRequest";

const origin = "https://maps.test";
const fallback = { "sec-fetch-site": "same-origin" };
function check(headers: Record<string, string>, body?: BodyInit, binary = false) {
  return checkMutationRequest(new Request(origin, { method: "POST", headers, body }), binary);
}

beforeEach(() => { jest.replaceProperty(process, "env", { NODE_ENV: "test" }); });
afterEach(() => { jest.restoreAllMocks(); });

it.each(["null", "", "bad", origin + "/", origin + ":8080", "http://maps.test",
  origin + ", " + origin, origin + "/path", "https://user@maps.test"])(
  "Origin %s の不一致は Fetch Metadata で救済しない", async (value) => {
    expect(await check({ ...fallback, origin: value })).toMatchObject({ status: 403 });
  },
);

it("Origin 欠落時のみ same-origin で許可する", async () => {
  expect(await check({})).toMatchObject({ status: 403 });
  expect(await check({ "sec-fetch-site": "same-site" })).toMatchObject({ status: 403 });
  expect(await check(fallback)).toBeInstanceOf(Request);
});

it("AUTH_URL、公開 URL、要求 URL の順で選び不正設定は拒否する", async () => {
  process.env.NEXT_PUBLIC_APP_URL = "https://public.test/path";
  expect(await check({ origin })).toMatchObject({ status: 403 });
  process.env.AUTH_URL = " ";
  expect(await check({ origin: "https://public.test" })).toBeInstanceOf(Request);
  process.env.AUTH_URL = origin + "/auth";
  expect(await check({ origin })).toBeInstanceOf(Request);
  process.env.AUTH_URL = "broken";
  expect(await check({ origin })).toMatchObject({ status: 403 });
});

it("形式なしの空ストリームを空本文にし、非空なら415", async () => {
  const empty = await check({ origin }, new Uint8Array());
  expect(empty).toBeInstanceOf(Request);
  expect(empty.body).toBeNull();
  expect(await check({ origin, "content-length": "0" }, Uint8Array.of(1))).toMatchObject({ status: 415 });
});

it("JSON と終了用のバイナリを区別し本文を維持する", async () => {
  const json = { origin, "content-type": "Application/JSON; charset=utf-8" };
  const binary = { origin, "content-type": "application/octet-stream" };
  expect(await (await check(json, "{}")).text()).toBe("{}");
  expect(await check(binary, "x")).toMatchObject({ status: 415 });
  expect(await check(json, "{}", true)).toMatchObject({ status: 415 });
  expect(await check(binary, "x", true)).toBeInstanceOf(Request);
});

it.each(["", "text/plain", "application/jsonx", "application/json; bad", "application/json, text/plain"])(
  "不正な形式 %s は空本文でも415", async (type) => {
    expect(await check({ origin, "content-type": type })).toMatchObject({ status: 415 });
  },
);
