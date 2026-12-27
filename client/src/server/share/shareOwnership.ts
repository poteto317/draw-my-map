import type { ShareResult } from "@/domain/share/shareResult";
import { requireOwner, type ShareSession } from "@/domain/share/shareSession";
import { guardStorage } from "@/server/common/guardStorage";
import type { ShareLinkRecord, SharedMapRecord } from "@/server/share/shareRecords";
import type { ShareStore } from "@/server/share/shareStore";

export async function requireOwnedMap(
  store: ShareStore,
  session: ShareSession,
  mapId: string,
): Promise<ShareResult<SharedMapRecord>> {
  const owner = requireOwner(session);
  if (!owner.ok) return owner;
  return guardStorage(async () => {
    const map = await store.getMap(mapId);
    if (!map || map.ownerUserId !== owner.value.userId) {
      return { ok: false, reason: "not-found" };
    }
    return { ok: true, value: map };
  });
}

export async function requireOwnedLink(
  store: ShareStore,
  session: ShareSession,
  linkId: string,
): Promise<ShareResult<{ link: ShareLinkRecord; map: SharedMapRecord }>> {
  const owner = requireOwner(session);
  if (!owner.ok) return owner;
  return guardStorage(async () => {
    const link = await store.getLink(linkId);
    if (!link) return { ok: false, reason: "not-found" };
    const map = await store.getMap(link.sharedMapId);
    if (!map || map.ownerUserId !== owner.value.userId) {
      return { ok: false, reason: "not-found" };
    }
    return { ok: true, value: { link, map } };
  });
}
