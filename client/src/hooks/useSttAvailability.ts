"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchSttStatus } from "@/services/stt/sttClient";

export type UseSttAvailabilityReturn = {
  readonly sttAvailable: boolean;
  refreshSttAvailability: () => Promise<boolean>;
};

export function useSttAvailability(fetchImpl?: typeof fetch): UseSttAvailabilityReturn {
  const resolveFetchImpl = useCallback((): typeof fetch | undefined => {
    if (fetchImpl !== undefined) return fetchImpl;
    return typeof fetch !== "undefined" ? fetch : undefined;
  }, [fetchImpl]);

  const [sttAvailable, setSttAvailable] = useState(false);

  const refreshSttAvailability = useCallback(async (): Promise<boolean> => {
    const impl = resolveFetchImpl();
    if (impl === undefined) {
      setSttAvailable(false);
      return false;
    }
    const status = await fetchSttStatus({ fetchImpl: impl });
    setSttAvailable(status.available);
    return status.available;
  }, [resolveFetchImpl]);

  useEffect(() => {
    const impl = resolveFetchImpl();
    if (impl === undefined) return;
    let cancelled = false;
    void fetchSttStatus({ fetchImpl: impl }).then((status) => {
      if (!cancelled) setSttAvailable(status.available);
    });
    return () => {
      cancelled = true;
    };
  }, [resolveFetchImpl]);

  return { sttAvailable, refreshSttAvailability };
}