import OpenAI from "openai";
import type { SttConfig } from "@/server/stt/sttConfig";
import { sttFailure, type SttErrorKind } from "@/server/stt/sttErrors";

export const OPENAI_BASE_URL = "https://api.openai.com/v1";

export type OpenAIClientOptions = {
  apiKey: string;
  organization: null;
  project: null;
  baseURL: string;
  timeout: number;
  maxRetries: number;
  logLevel: "off";
};

export type WhisperTranscriptionInput = {
  audio: Blob;
  fileName: string;
  mimeType: string;
  signal: AbortSignal;
};

export type WhisperTranscriber = (input: WhisperTranscriptionInput) => Promise<string>;

export type OpenAITranscriptionsClient = {
  audio: {
    transcriptions: {
      create(
        body: { file: File; model: string; language: string },
        options: { signal: AbortSignal },
      ): Promise<{ text: string }>;
    };
  };
};

function statusOf(error: unknown): number | null {
  return error instanceof OpenAI.APIError && typeof error.status === "number" ? error.status : null;
}

function classifyError(error: unknown): SttErrorKind {
  if (error instanceof OpenAI.APIUserAbortError) return "upstream";
  if (error instanceof OpenAI.APIConnectionTimeoutError) return "upstream";
  if (error instanceof OpenAI.APIConnectionError) return "upstream";
  return "upstream";
}

export function createOpenAIWhisperTranscriber(
  config: Pick<SttConfig, "apiKey" | "model">,
  createClient: (options: OpenAIClientOptions) => OpenAITranscriptionsClient = (options) => new OpenAI(options),
): WhisperTranscriber {
  const client = createClient({
    apiKey: config.apiKey,
    organization: null,
    project: null,
    baseURL: OPENAI_BASE_URL,
    timeout: 120_000,
    maxRetries: 0,
    logLevel: "off",
  });
  return async ({ audio, fileName, mimeType, signal }) => {
    const file = new File([audio], fileName, { type: mimeType });
    try {
      const result = await client.audio.transcriptions.create(
        { file, model: config.model, language: "ja" },
        { signal },
      );
      return result.text;
    } catch (error) {
      throw sttFailure(classifyError(error), statusOf(error) ?? undefined);
    }
  };
}