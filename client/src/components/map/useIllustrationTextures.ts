"use client";

import { useEffect, useRef, useState } from "react";
import { createBrowserFrameScheduler } from "@/components/map/browserMapVisibilityEnvironment";
import { loadIllustrationTexture } from "@/components/map/pixi/illustrationTextureLoader";
import type { PixiRuntime } from "@/components/map/pixi/pixiTypes";
import type { Node } from "@/types/node";
import type { Texture } from "pixi.js";

const NO_TEXTURES: ReadonlyMap<string, Texture> = new Map();

type FrameScheduler = ReturnType<typeof createBrowserFrameScheduler>;

// runtime ごとの読み込み状態。nodes が変わっても読み込み中の結果を捨てないように、
// 破棄の判断（disposed）は effect の実行ごとではなく runtime ごとに持つ。
// pendingFrame は、完了を state に反映するフレームの id（無ければ null）。
// クリーンアップがキャンセルできるよう、effect のクロージャではなく session に置く。
type TextureSession = {
  runtime: PixiRuntime;
  requested: Set<string>;
  textures: Map<string, Texture>;
  disposed: boolean;
  pendingFrame: number | null;
  scheduler: FrameScheduler;
};

type LoadedTextures = {
  runtime: PixiRuntime;
  textures: ReadonlyMap<string, Texture>;
};

// 完了のたびに state を更新せず、1 フレームにつき 1 回だけ最新の session.textures を丸ごと渡す。
// 保留中は追加で要求しない（張り直さないので、完了が続いても反映が先延ばしにならない）。
function scheduleFlush(session: TextureSession, setLoaded: (loaded: LoadedTextures) => void) {
  if (session.pendingFrame !== null) return;
  session.pendingFrame = session.scheduler.requestFrame(() => {
    // 先に戻すので、このコールバックの後に届いた完了は新しいフレームを要求できる
    session.pendingFrame = null;
    // キャンセルが間に合わなかった場合の保険（破棄の後に setState しない）
    if (session.disposed) return;
    setLoaded({ runtime: session.runtime, textures: new Map(session.textures) });
  });
}

export function useIllustrationTextures(
  runtime: PixiRuntime | null,
  nodes: readonly Node[],
): ReadonlyMap<string, Texture> {
  const [loaded, setLoaded] = useState<LoadedTextures | null>(null);
  const sessionRef = useRef<TextureSession | null>(null);

  // runtime が変わる・アンマウントするときは、保留中のフレームをキャンセルし、その runtime のテクスチャを破棄する
  // （フレームで反映する前のテクスチャも session.textures にあるので、ここで破棄される）。
  // マップの置き換えで使われなくなったテクスチャは、枚数が少なく、ここで破棄されるので、その場では破棄しない。
  useEffect(() => {
    if (runtime === null) return;
    const session: TextureSession = {
      runtime,
      requested: new Set(),
      textures: new Map(),
      disposed: false,
      pendingFrame: null,
      scheduler: createBrowserFrameScheduler(window, performance),
    };
    sessionRef.current = session;
    return () => {
      session.disposed = true;
      if (session.pendingFrame !== null) {
        session.scheduler.cancelFrame(session.pendingFrame);
        session.pendingFrame = null;
      }
      session.textures.forEach((texture) => texture.destroy(true));
      session.textures.clear();
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, [runtime]);

  useEffect(() => {
    const session = sessionRef.current;
    if (runtime === null || session === null || session.runtime !== runtime) return;

    for (const node of nodes) {
      const url = node.illustration;
      if (url === undefined || session.requested.has(url)) continue;
      session.requested.add(url);
      loadIllustrationTexture(runtime.constructors.Texture, url).then(
        (texture) => {
          if (session.disposed) {
            texture.destroy(true);
            return;
          }
          session.textures.set(url, texture);
          scheduleFlush(session, setLoaded);
        },
        // 読み込めない画像は、イラストなしのままにする（再試行しない。フレームも要求しない）
        () => {},
      );
    }
  }, [runtime, nodes]);

  return loaded !== null && loaded.runtime === runtime ? loaded.textures : NO_TEXTURES;
}
