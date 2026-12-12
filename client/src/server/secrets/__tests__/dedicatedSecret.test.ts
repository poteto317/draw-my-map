/** @jest-environment node */

import { isSecretConfigured, readDedicatedSecret } from "@/server/secrets/dedicatedSecret";

const NAMES = ["CF_SHARE_TOKEN_SECRET", "CF_COLLAB_TICKET_SECRET"] as const;
const UNSET_VALUES: (string | undefined)[] = [undefined, "", "   "];

describe("readDedicatedSecret", () => {
  describe.each(NAMES)("%s", (name) => {
    it.each(["production", "development", "test", undefined, "staging"])(
      "専用の秘密があれば NODE_ENV=%s でもその値を返す",
      (nodeEnv) => {
        expect(
          readDedicatedSecret(
            {
              NODE_ENV: nodeEnv,
              [name]: "dedicated-secret",
              AUTH_SECRET: "auth-secret",
            },
            name,
          ),
        ).toBe("dedicated-secret");
      },
    );

    it("前後に空白のある値は trim せずに返す", () => {
      expect(
        readDedicatedSecret(
          { NODE_ENV: "production", [name]: " dedicated-secret\n" },
          name,
        ),
      ).toBe(" dedicated-secret\n");
    });

    const cross = (nodeEnvs: (string | undefined)[]) =>
      UNSET_VALUES.flatMap((value) =>
        nodeEnvs.map((nodeEnv) => [value, nodeEnv] as const),
      );

    it.each(cross(["development", "test"]))(
      "専用の秘密が %p で NODE_ENV=%p なら AUTH_SECRET を返す",
      (value, nodeEnv) => {
        expect(
          readDedicatedSecret(
            { NODE_ENV: nodeEnv, [name]: value, AUTH_SECRET: "auth-secret" },
            name,
          ),
        ).toBe("auth-secret");
      },
    );

    it.each(
      cross(["production", undefined, "", "staging", "Production", " test"]),
    )(
      "専用の秘密が %p で NODE_ENV=%p なら AUTH_SECRET があっても null",
      (value, nodeEnv) => {
        expect(
          readDedicatedSecret(
            { NODE_ENV: nodeEnv, [name]: value, AUTH_SECRET: "auth-secret" },
            name,
          ),
        ).toBeNull();
      },
    );

    it.each(
      UNSET_VALUES.flatMap((authSecret) =>
        ["development", "test", "production", undefined].map(
          (nodeEnv) => [authSecret, nodeEnv] as const,
        ),
      ),
    )("AUTH_SECRET が %p で NODE_ENV=%p なら null", (authSecret, nodeEnv) => {
      expect(
        readDedicatedSecret(
          { NODE_ENV: nodeEnv, AUTH_SECRET: authSecret },
          name,
        ),
      ).toBeNull();
    });
  });

  it("もう一方の専用の秘密を読まない", () => {
    expect(
      readDedicatedSecret(
        { NODE_ENV: "production", CF_COLLAB_TICKET_SECRET: "ticket" },
        "CF_SHARE_TOKEN_SECRET",
      ),
    ).toBeNull();
    expect(
      readDedicatedSecret(
        { NODE_ENV: "production", CF_SHARE_TOKEN_SECRET: "share" },
        "CF_COLLAB_TICKET_SECRET",
      ),
    ).toBeNull();
  });
});

describe("isSecretConfigured", () => {
  it.each([undefined, "", "   ", "\n\t"])("%j は未設定", (value) => {
    expect(isSecretConfigured(value)).toBe(false);
  });

  it.each(["x", " secret\n"])("%j は設定済み", (value) => {
    expect(isSecretConfigured(value)).toBe(true);
  });
});
