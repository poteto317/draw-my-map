import type { ShareMentionParticipant } from "@/domain/share/shareNotification";

/**
 * 本文中の `@表示名` を参加者リストと照合する。
 * 任意位置の `@` を開始とみなす（単語境界は要求しない。クライアント autocomplete と同じ）。
 * 最長一致・表示名完全一致がちょうど 1 人のときだけ返す。同一 userId は 1 回に畳む。
 * actor 除外は呼び出し側の責務。
 */
export function parseShareMentions(
  body: string,
  participants: readonly ShareMentionParticipant[],
): ShareMentionParticipant[] {
  if (body.length === 0 || participants.length === 0) {
    return [];
  }

  const namesByLengthDesc = uniqueDisplayNamesSortedByLengthDesc(participants);
  const resolved: ShareMentionParticipant[] = [];
  const seenUserIds = new Set<string>();

  let i = 0;
  while (i < body.length) {
    if (body[i] !== "@") {
      i += 1;
      continue;
    }

    const matchedName = findLongestMatchingName(body, i + 1, namesByLengthDesc);
    if (matchedName === null) {
      i += 1;
      continue;
    }

    const matches = participants.filter((p) => p.displayName === matchedName);
    const uniqueByUserId = uniqueParticipantsByUserId(matches);
    if (uniqueByUserId.length === 1) {
      const only = uniqueByUserId[0];
      if (!seenUserIds.has(only.userId)) {
        seenUserIds.add(only.userId);
        resolved.push({ userId: only.userId, displayName: only.displayName });
      }
    }

    i += 1 + matchedName.length;
  }

  return resolved;
}

function uniqueDisplayNamesSortedByLengthDesc(
  participants: readonly ShareMentionParticipant[],
): string[] {
  const names = new Set<string>();
  for (const p of participants) {
    if (p.displayName.length > 0) {
      names.add(p.displayName);
    }
  }
  return [...names].sort((a, b) => b.length - a.length || a.localeCompare(b));
}

function findLongestMatchingName(
  body: string,
  start: number,
  namesByLengthDesc: readonly string[],
): string | null {
  for (const name of namesByLengthDesc) {
    if (body.startsWith(name, start)) {
      return name;
    }
  }
  return null;
}

function uniqueParticipantsByUserId(
  participants: readonly ShareMentionParticipant[],
): ShareMentionParticipant[] {
  const seen = new Set<string>();
  const out: ShareMentionParticipant[] = [];
  for (const p of participants) {
    if (seen.has(p.userId)) {
      continue;
    }
    seen.add(p.userId);
    out.push(p);
  }
  return out;
}
