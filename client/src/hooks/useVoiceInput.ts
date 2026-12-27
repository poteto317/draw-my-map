"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLatestRef } from "@/hooks/useLatestRef";
import type { InsertForestResult } from "@/hooks/useNodes";
import type { ForestItem } from "@/domain/nodes/nodeForestInsertion";
import { normalizeVoiceMemoTranscript } from "@/domain/voice/normalizeVoiceMemoTranscript";
import { normalizeVoiceTranscript } from "@/domain/voice/normalizeVoiceTranscript";
import {
  createSpeechRecognitionAdapter,
  type CreateSpeechRecognitionAdapterOptions,
  type SpeechRecognitionAdapter,
} from "@/domain/voice/speechRecognitionAdapter";
import { transcribeSttAudio } from "@/services/stt/sttClient";
import { resolveBrowserServerSttSessionDeps } from "@/domain/voice/resolveBrowserServerSttSessionDeps";
import { probeWebSpeechSupported, resolveVoiceInputAvailable } from "@/domain/voice/voiceInputAvailability";
import {
  createServerSttSession,
  type ServerSttSession,
  type ServerSttSessionDeps,
} from "@/domain/voice/serverSttSession";
import { shouldFallbackWebSpeechToServerStt } from "@/domain/voice/voiceInputServerFallback";
import { useSttAvailability } from "@/hooks/useSttAvailability";

export type VoiceInsertForest = (
  items: readonly ForestItem[],
  target: { kind: "child"; parentId: number } | { kind: "root" },
) => InsertForestResult;

export type UseVoiceInputOptions = {
  readonly selectedNodeId: number | null;
  readonly selectedNodeIds: readonly number[];
  readonly insertForest: VoiceInsertForest;
  readonly selectNode: (id: number | null) => void;
  readonly onInsertSuccess?: (rootId: number) => void;
  readonly onRecognitionError?: (message: string) => void;
  readonly onStoppedExclusive?: () => void;
  readonly voiceDestination?: "node" | "memo";
  readonly onAppendMemoTranscript?: (text: string) => void;
  readonly adapterOptions?: CreateSpeechRecognitionAdapterOptions;
  readonly fetchImpl?: typeof fetch;
  readonly serverSttDeps?: Partial<ServerSttSessionDeps>;
};

export type StartVoiceInputOptions = {
  /** 直前に refreshVoiceAvailability で得た値。省略時は start 内で再取得する */
  readonly voiceInputAvailable?: boolean;
};

export type UseVoiceInputReturn = {
  readonly listening: boolean;
  readonly interimTranscript: string;
  readonly speechSupported: boolean;
  readonly suppressedAfterFailure: boolean;
  start: (options?: StartVoiceInputOptions) => Promise<boolean>;
  stop: () => void;
  toggle: () => void;
  stopForExclusive: () => void;
  clearInterim: () => void;
  resetAfterFailure: () => void;
  readonly webSpeechSupported: boolean;
  refreshVoiceAvailability: () => Promise<boolean>;
};

export function useVoiceInput({
  selectedNodeId,
  selectedNodeIds,
  insertForest,
  selectNode,
  onInsertSuccess,
  onRecognitionError,
  onStoppedExclusive,
  voiceDestination = "node",
  onAppendMemoTranscript,
  adapterOptions,
  fetchImpl,
  serverSttDeps,
}: UseVoiceInputOptions): UseVoiceInputReturn {
  const [listening, setListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [suppressedAfterFailure, setSuppressedAfterFailure] = useState(false);
  const suppressedAfterFailureRef = useRef(false);
  const adapterRef = useRef<SpeechRecognitionAdapter | null>(null);
  const listeningRef = useRef(false);
  const pendingRestartRef = useRef(false);
  const exclusiveStopRef = useRef(false);
  const serverSessionRef = useRef<ServerSttSession | null>(null);
  const usedServerFallbackRef = useRef(false);

  const [webSpeechSupported] = useState(() => probeWebSpeechSupported(() => createSpeechRecognitionAdapter({
    onInterim: () => {},
    onFinal: () => {},
    onError: () => {},
    onEnd: () => {},
  }, adapterOptions)));
  const { sttAvailable, refreshSttAvailability } = useSttAvailability(fetchImpl);

  const speechSupported = resolveVoiceInputAvailable(webSpeechSupported, sttAvailable);
  const sttAvailableRef = useLatestRef(sttAvailable);
  const voiceDestinationRef = useLatestRef(voiceDestination);
  const onAppendMemoTranscriptRef = useLatestRef(onAppendMemoTranscript);

  const refreshVoiceAvailability = useCallback(async (): Promise<boolean> => {
    const available = await refreshSttAvailability();
    return resolveVoiceInputAvailable(webSpeechSupported, available);
  }, [refreshSttAvailability, webSpeechSupported]);

  const updateListening = useCallback((value: boolean): void => {
    listeningRef.current = value;
    setListening(value);
  }, []);

  const disposeAdapter = useCallback(() => {
    adapterRef.current?.dispose();
    adapterRef.current = null;
  }, []);

  const insertFromTranscript = useCallback((raw: string) => {
    if (voiceDestinationRef.current === "memo") {
      const text = normalizeVoiceMemoTranscript(raw);
      if (text === null) return;
      onAppendMemoTranscriptRef.current?.(text);
      return;
    }
    const label = normalizeVoiceTranscript(raw);
    if (label === null) return;
    const target = selectedNodeIds.length === 1 && selectedNodeId !== null
      ? { kind: "child" as const, parentId: selectedNodeId }
      : { kind: "root" as const };
    const result = insertForest([{ label, parentIndex: null }], target);
    if (!result.ok) {
      suppressedAfterFailureRef.current = true;
      setSuppressedAfterFailure(true);
      return;
    }
    suppressedAfterFailureRef.current = false;
    setSuppressedAfterFailure(false);
    selectNode(result.rootId);
    onInsertSuccess?.(result.rootId);
  }, [
    insertForest,
    onAppendMemoTranscriptRef,
    onInsertSuccess,
    selectNode,
    selectedNodeId,
    selectedNodeIds.length,
    voiceDestinationRef,
  ]);

  const insertFromTranscriptRef = useLatestRef(insertFromTranscript);

  const disposeServerSession = useCallback(() => {
    serverSessionRef.current?.dispose();
    serverSessionRef.current = null;
  }, []);

  const onRecognitionErrorRef = useLatestRef(onRecognitionError);

  const ensureServerSession = useCallback((): ServerSttSession => {
    if (serverSessionRef.current !== null) return serverSessionRef.current;
    const baseDeps = resolveBrowserServerSttSessionDeps(transcribeSttAudio, serverSttDeps, fetchImpl);
    if (baseDeps === null) {
      throw new Error("MediaRecorder unavailable");
    }
    const session = createServerSttSession({
      onTranscript: (text) => {
        if (!listeningRef.current || exclusiveStopRef.current) return;
        insertFromTranscriptRef.current(text);
      },
      onFailure: () => {
        updateListening(false);
        disposeServerSession();
        onRecognitionErrorRef.current?.("network");
      },
    }, baseDeps);
    serverSessionRef.current = session;
    return session;
  }, [
    disposeServerSession,
    fetchImpl,
    insertFromTranscriptRef,
    onRecognitionErrorRef,
    serverSttDeps,
    updateListening,
  ]);

  const startServerSession = useCallback(async (): Promise<boolean> => {
    try {
      const session = ensureServerSession();
      return await session.start();
    } catch {
      return false;
    }
  }, [ensureServerSession]);

  const tryFallbackToServerStt = useCallback((errorCode: string): boolean => {
    if (!shouldFallbackWebSpeechToServerStt(errorCode)) return false;
    if (!sttAvailableRef.current || usedServerFallbackRef.current) return false;
    usedServerFallbackRef.current = true;
    setInterimTranscript("");
    disposeAdapter();
    void startServerSession().then((ok) => {
      if (!ok) {
        updateListening(false);
        disposeServerSession();
        onRecognitionErrorRef.current?.(errorCode);
      }
    });
    return true;
  }, [
    disposeAdapter,
    disposeServerSession,
    onRecognitionErrorRef,
    startServerSession,
    sttAvailableRef,
    updateListening,
  ]);

  const ensureAdapter = useCallback(() => {
    if (adapterRef.current !== null) return adapterRef.current;
    const adapter = createSpeechRecognitionAdapter({
      onInterim: (text) => {
        setInterimTranscript(text);
      },
      onFinal: (text) => {
        setInterimTranscript("");
        if (!listeningRef.current || exclusiveStopRef.current) return;
        insertFromTranscriptRef.current(text);
      },
      onError: (code) => {
        if (code === "aborted") {
          updateListening(false);
          setInterimTranscript("");
          disposeAdapter();
          return;
        }
        if (tryFallbackToServerStt(code)) return;
        updateListening(false);
        setInterimTranscript("");
        disposeAdapter();
        onRecognitionError?.(code);
      },
      onEnd: () => {
        if (!listeningRef.current || exclusiveStopRef.current) return;
        if (suppressedAfterFailureRef.current) return;
        if (pendingRestartRef.current) return;
        pendingRestartRef.current = true;
        try {
          adapterRef.current?.start();
        } finally {
          pendingRestartRef.current = false;
        }
      },
    }, adapterOptions);
    adapterRef.current = adapter;
    return adapter;
  }, [
    adapterOptions,
    disposeAdapter,
    insertFromTranscriptRef,
    onRecognitionError,
    tryFallbackToServerStt,
    updateListening,
  ]);

  const stopInternal = useCallback((exclusive: boolean) => {
    exclusiveStopRef.current = exclusive;
    updateListening(false);
    setInterimTranscript("");
    adapterRef.current?.stop();
    disposeAdapter();
    serverSessionRef.current?.stop();
    disposeServerSession();
    if (exclusive) onStoppedExclusive?.();
  }, [disposeAdapter, disposeServerSession, onStoppedExclusive, updateListening]);

  const start = useCallback(async (options?: StartVoiceInputOptions): Promise<boolean> => {
    if (listeningRef.current) return false;
    const available = options?.voiceInputAvailable ?? await refreshVoiceAvailability();
    if (!available) return false;
    exclusiveStopRef.current = false;
    suppressedAfterFailureRef.current = false;
    setSuppressedAfterFailure(false);
    usedServerFallbackRef.current = false;

    if (webSpeechSupported) {
      const adapter = ensureAdapter();
      if (adapter === null) {
        if (sttAvailableRef.current && await startServerSession()) {
          updateListening(true);
          return true;
        }
        return false;
      }
      updateListening(true);
      try {
        adapter.start();
      } catch {
        if (sttAvailableRef.current && !usedServerFallbackRef.current) {
          usedServerFallbackRef.current = true;
          disposeAdapter();
          if (await startServerSession()) return true;
        }
        updateListening(false);
        onRecognitionError?.("audio-capture");
        return false;
      }
      return true;
    }

    if (!sttAvailableRef.current) return false;
    if (!(await startServerSession())) return false;
    updateListening(true);
    return true;
  }, [
    ensureAdapter,
    disposeAdapter,
    onRecognitionError,
    refreshVoiceAvailability,
    startServerSession,
    sttAvailableRef,
    updateListening,
    webSpeechSupported,
  ]);

  const stop = useCallback(() => {
    stopInternal(false);
  }, [stopInternal]);

  const stopForExclusive = useCallback(() => {
    if (!listeningRef.current) return;
    stopInternal(true);
  }, [stopInternal]);

  const toggle = useCallback(() => {
    if (listeningRef.current) stop();
    else void start();
  }, [start, stop]);

  useEffect(() => () => {
    disposeAdapter();
    disposeServerSession();
    listeningRef.current = false;
  }, [disposeAdapter, disposeServerSession]);

  return {
    listening,
    interimTranscript,
    speechSupported,
    suppressedAfterFailure,
    start,
    stop,
    toggle,
    stopForExclusive,
    clearInterim: () => setInterimTranscript(""),
    resetAfterFailure: () => {
      suppressedAfterFailureRef.current = false;
      setSuppressedAfterFailure(false);
    },
    webSpeechSupported,
    refreshVoiceAvailability,
  };
}