export type EmailSendResult = { ok: true } | { ok: false; reason: string };

export type EmailSender = {
  send(input: { to: string; subject: string; text: string }): Promise<EmailSendResult>;
};
