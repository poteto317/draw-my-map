CREATE TABLE IF NOT EXISTS share_email_limits (
  recipient_hash TEXT PRIMARY KEY NOT NULL,
  latest_ms INTEGER NOT NULL,
  previous_ms INTEGER,
  third_ms INTEGER
);
