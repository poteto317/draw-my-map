"use client";

import { useEffect, useState } from "react";
import { pointerCoarseMediaQuery } from "@/domain/view/pointerCoarse";

function readInitialPointerCoarse(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(pointerCoarseMediaQuery()).matches;
}

export function usePointerCoarse(): boolean {
  const [pointerCoarse, setPointerCoarse] = useState(readInitialPointerCoarse);

  /* eslint-disable react-hooks/set-state-in-effect -- matchMedia 初回同期 */
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const media = window.matchMedia(pointerCoarseMediaQuery());
    const listener = (event: MediaQueryListEvent) => {
      setPointerCoarse(event.matches);
    };
    setPointerCoarse(media.matches);
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  return pointerCoarse;
}