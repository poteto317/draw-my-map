import type {
  ShareCommenter,
  ShareSession,
} from "@/domain/share/shareSession";
import type { ShareUserEmailStore } from "@/server/share/shareUserEmailStore";

/**
 * リクエスト内でセッション取得と通知先の保存をそれぞれ 1 回に抑える。
 * 認証時には書き込まず、レート制限通過後に saveSessionEmail で保存する。
 */
export function wrapShareProvidersWithEmailUpsert(args: {
  getSession: () => Promise<ShareSession>;
  getCommenter: () => Promise<ShareCommenter | null>;
  emailStore: ShareUserEmailStore;
  nowIso?: () => string;
}): {
  getSession: () => Promise<ShareSession>;
  getCommenter: () => Promise<ShareCommenter | null>;
  saveSessionEmail: () => Promise<void>;
} {
  const nowIso = args.nowIso ?? (() => new Date().toISOString());
  let sessionPromise: Promise<ShareSession> | undefined;
  let savePromise: Promise<void> | undefined;

  const loadSession = (): Promise<ShareSession> => {
    sessionPromise ??= args.getSession();
    return sessionPromise;
  };

  async function saveEmail(session: NonNullable<ShareSession>): Promise<void> {
    try {
      await args.emailStore.upsert({
        userId: session.userId,
        email: session.email,
        updatedAt: nowIso(),
      });
    } catch {
      // 通知先の保存失敗は共有操作の成否に影響させない。
    }
  }

  return {
    getSession: loadSession,

    async getCommenter() {
      const session = await loadSession();
      if (session !== null) {
        // session があれば同一主体の commenter を導出し、auth の再入を避ける（L-1032）
        return {
          userId: session.userId,
          displayName: session.displayName,
        };
      }
      // email 無しで session が null のときだけ従来の commenter 経路
      return args.getCommenter();
    },

    async saveSessionEmail() {
      // 保存のために新たな認証を始めない。
      const session = await sessionPromise;
      if (!session) return;
      savePromise ??= saveEmail(session);
      return savePromise;
    },
  };
}
