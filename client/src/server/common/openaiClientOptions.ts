// OPENAI_BASE_URL・OPENAI_ORG_ID・OPENAI_PROJECT_ID を SDK に読ませない（L-752）
// OPENAI_CUSTOM_HEADERS は SDK が必ず読むので、サーバーの環境で設定しない（inventory §2.4）
export const OPENAI_BASE_URL = "https://api.openai.com/v1";

export type OpenAIClientOptions = {
  apiKey: string;
  organization: null;
  project: null;
  baseURL: string;
  timeout: number;
  maxRetries: number;
  // SDK のログを OPENAI_LOG で変えさせない（プロンプトをログに出さない。L-017・L-752）
  logLevel: "off";
};

/** OpenAI の SDK に渡す設定。時間の上限（ミリ秒）は用途ごとに呼び出し側が決める */
export function createOpenAIClientOptions(apiKey: string, timeout: number): OpenAIClientOptions {
  return {
    apiKey,
    organization: null,
    project: null,
    baseURL: OPENAI_BASE_URL,
    timeout,
    maxRetries: 0,
    logLevel: "off",
  };
}
