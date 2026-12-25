import OpenAI from "openai";
import { createOpenAIClientOptions, type OpenAIClientOptions } from "@/server/common/openaiClientOptions";
import type { SttConfig } from "@/server/stt/sttConfig";
import { sttFailure, type SttErrorKind } from "@/server/stt/sttErrors";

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
  const client = createClient(createOpenAIClientOptions(config.apiKey, 120_000));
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