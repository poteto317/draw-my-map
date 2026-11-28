/** @jest-environment node */
import { readSttAllowedHosts, readSttConfig, STT_DEFAULT_MODEL, STT_MAX_AUDIO_BYTES } from "@/server/stt/sttConfig";

describe("STT_MAX_AUDIO_BYTES", () => {
  it("25 MiB", () => {
    expect(STT_MAX_AUDIO_BYTES).toBe(25 * 1024 * 1024);
  });
});

describe("readSttConfig", () => {
  it.each<[string, Record<string, string | undefined>, ReturnType<typeof readSttConfig>]>([
    ["OPENAI_API_KEY が無い", {}, null],
    ["鍵だけ", { OPENAI_API_KEY: "sk-test" }, { apiKey: "sk-test", model: STT_DEFAULT_MODEL, allowedHosts: expect.any(Set) }],
    ["モデルの上書き", { OPENAI_API_KEY: "sk-test", STT_OPENAI_MODEL: " whisper-large " }, { apiKey: "sk-test", model: "whisper-large", allowedHosts: expect.any(Set) }],
    ["空白だけのキーは未設定", { OPENAI_API_KEY: "  \n" }, null],
    ["末尾改行付きのキーは trim", { OPENAI_API_KEY: "sk-test\n" }, { apiKey: "sk-test", model: STT_DEFAULT_MODEL, allowedHosts: expect.any(Set) }],
    ["空白だけのモデルは既定", { OPENAI_API_KEY: "sk-test", STT_OPENAI_MODEL: "  " }, { apiKey: "sk-test", model: STT_DEFAULT_MODEL, allowedHosts: expect.any(Set) }],
  ])("%s", (_name, env, expected) => {
    const config = readSttConfig(env);
    if (expected === null) {
      expect(config).toBeNull();
      return;
    }
    expect(config).toMatchObject({ apiKey: expected.apiKey, model: expected.model });
    if (expected.allowedHosts) {
      expect(config?.allowedHosts).toEqual(readSttAllowedHosts(env));
    }
  });
});

describe("readSttAllowedHosts", () => {
  it.each<[string, Record<string, string | undefined>, string[]]>([
    ["未設定なら既定の 3 種", {}, ["localhost", "127.0.0.1", "[::1]"]],
    ["STT_ALLOWED_HOSTS で足す", { STT_ALLOWED_HOSTS: " 192.168.1.10 , MyMac.Local\n" }, ["localhost", "127.0.0.1", "[::1]", "192.168.1.10", "mymac.local"]],
    ["ホスト名として読めない項目は無視", { STT_ALLOWED_HOSTS: "evil@localhost, ok.test" }, ["localhost", "127.0.0.1", "[::1]", "ok.test"]],
  ])("%s", (_name, env, expected) => {
    expect([...readSttAllowedHosts(env)]).toEqual(expected);
  });
});