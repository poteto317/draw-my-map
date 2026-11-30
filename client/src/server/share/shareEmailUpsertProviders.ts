import type {
  ShareCommenter,
  ShareSession,
} from "@/domain/share/shareSession";
import type { ShareUserEmailStore } from "@/server/share/shareUserEmailStore";

async function upsertEmailBestEffort(
  emailStore: ShareUserEmailStore,
  userId: string,
  email: string,
  updatedAt: string,
): Promise<void> {
  try {
    await emailStore.upsert({ userId, email, updatedAt });
  } catch {
    // best-effort（L-001）。コメント／通知の Result に混ぜない
  }
}

/**
 * getSession / getCommenter 成功時に Auth 由来 email を upsert するラッパ。
 * commenter 型には email を載せない。失敗は握りつぶす。
 * 同一ラップ内では session 取得と upsert を1回に抑える。
 */
export function wrapShareProvidersWithEmailUpsert(args: {
  getSession: () => Promise<ShareSession>;
  getCommenter: () => Promise<ShareCommenter | null>;
  emailStore: ShareUserEmailStore;
  nowIso?: () => string;
}): {
  getSession: () => Promise<ShareSession>;
  getCommenter: () => Promise<ShareCommenter | null>;
} {
  const nowIso = args.nowIso ?? (() => new Date().toISOString());
  let sessionPromise: Promise<ShareSession> | undefined;
  let upsertStarted = false;

  const loadSession = (): Promise<ShareSession> => {
    sessionPromise ??= args.getSession();
    return sessionPromise;
  };

  const upsertFromSessionOnce = async (
    session: NonNullable<ShareSession>,
  ): Promise<void> => {
    if (upsertStarted) return;
    upsertStarted = true;
    await upsertEmailBestEffort(
      args.emailStore,
      session.userId,
      session.email,
      nowIso(),
    );
  };

  return {
    async getSession() {
      const session = await loadSession();
      if (session !== null) {
        await upsertFromSessionOnce(session);
      }
      return session;
    },

    async getCommenter() {
      const session = await loadSession();
      if (session !== null) {
        // session があれば同一主体の commenter を導出し、auth の再入を避ける（L-1032）
        await upsertFromSessionOnce(session);
        return {
          userId: session.userId,
          displayName: session.displayName,
        };
      }
      // email 無しで session が null のときだけ従来の commenter 経路
      return args.getCommenter();
    },
  };
}
