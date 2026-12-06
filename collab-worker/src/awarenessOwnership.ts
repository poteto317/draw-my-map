/** judge に渡す Worker の状況 */
export type AwarenessOwnershipContext = {
  /** Worker 自身の Awareness の clientID */
  roomClientId: number;
  /** Worker の Awareness の meta にある clientID の clock。見たことが無ければ undefined */
  clockOf: (clientId: number) => number | undefined;
};

export type AwarenessJudgement<E> = {
  /** 適用してよい項目（受けた順） */
  admitted: E[];
  /** この接続が状態付きで名乗った clientID（無ければ null）。適用したら commit する */
  claim: number | null;
  /** 状態付きの項目を 1 つ以上落とした（ログ awareness-client-limit） */
  rejectedState: boolean;
};

export type AwarenessOwnership<S> = {
  judge<E extends { clientID: number; clock: number; hasState: boolean }>(
    session: S,
    entries: readonly E[],
    context: AwarenessOwnershipContext,
  ): AwarenessJudgement<E>;
  commit(session: S, clientId: number): void;
  release(session: S): number | null;
};

/**
 * awareness の clientID の持ち主（接続）だけを持つ。Yjs と WebSocket に依存しない。
 * 持ち主の判定は owners だけで行う。held は「この接続が持っている clientID」の索引で、
 * owners.get(held.get(session)) === session のときだけ有効とみなす。held は WeakMap なので、
 * release を取りこぼしても閉じた接続への参照は残らない。
 *
 * lastUserId は clientID を最後に名乗った userId で、release の後も消さない。状態付きで名乗れるのは
 * その userId の接続だけにする（解放した clientID を別の userId の接続が先に取り、再接続した
 * 持ち主の presence が戻らなくなるのを防ぐ）。寿命は Worker の Awareness の meta と同じ（ルームの
 * 生存中は消さない）で、commit した clientID ごとに 1 件（数値と userId の文字列で数十 byte）、
 * 接続の回数の分だけ増える。接続の回数はチケットの発行と同時接続の上限で抑えられる。
 */
export function createAwarenessOwnership<S extends { userId: string }>(): AwarenessOwnership<S> {
  const owners = new Map<number, S>();
  const held = new WeakMap<S, number>();
  const lastUserId = new Map<number, string>();

  function currentClaim(session: S): number | null {
    const id = held.get(session);
    return id !== undefined && owners.get(id) === session ? id : null;
  }

  return {
    judge(session, entries, context) {
      const current = currentClaim(session);
      const admitted: (typeof entries)[number][] = [];
      let claim: number | null = null;
      let rejectedState = false;

      for (const entry of entries) {
        const { clientID } = entry;
        if (!entry.hasState) {
          // 状態の削除（null）。Worker 自身と、見ていない clientID は黙って落とす。
          if (clientID === context.roomClientId) continue;
          const knownClock = context.clockOf(clientID);
          if (knownClock === undefined) continue;
          // この接続が持ち主でない clientID は、Worker の見ている clock 以下のときだけ通す。
          // 正当な期限切れの削除は他人の clock を進めない（removeAwarenessStates）ので、この範囲で届く。
          // 大きな clock を通すと meta の clock がその値になり、持ち主の以後の状態がすべて捨てられる。
          if (clientID !== current && entry.clock > knownClock) continue;
          admitted.push(entry);
          continue;
        }
        if (clientID === context.roomClientId) {
          rejectedState = true;
          continue;
        }
        // 持ち主がいれば持ち主の userId と一致する（commit で両方を更新する）。release の後も残る。
        const ownerUserId = lastUserId.get(clientID);
        if (ownerUserId !== undefined && ownerUserId !== session.userId) {
          rejectedState = true;
          continue;
        }
        const named: number | null = claim ?? current;
        if (named !== null && named !== clientID) {
          rejectedState = true;
          continue;
        }
        claim = clientID;
        admitted.push(entry);
      }

      return { admitted, claim, rejectedState };
    },

    commit(session, clientId) {
      // 前の持ち主の held は消さない。currentClaim と release が owners.get(id) === session で
      // 確かめるので、移された古い接続の held は無効とみなされる（持ち主の判定の正本は owners）。
      owners.set(clientId, session);
      held.set(session, clientId);
      lastUserId.set(clientId, session.userId);
    },

    release(session) {
      const id = held.get(session);
      held.delete(session);
      if (id !== undefined && owners.get(id) === session) {
        owners.delete(id);
        return id;
      }
      return null;
    },
  };
}
