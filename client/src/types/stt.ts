export type SttClientErrorKind =
  | "forbidden"
  | "not-configured"
  | "too-large"
  | "rate-limited"
  | "upstream"
  | "invalid-request"
  | "network";
