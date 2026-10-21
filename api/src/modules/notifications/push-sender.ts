import type { Env } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: unknown;
}

export interface PushResult {
  ok: boolean;
  /** The device uninstalled the app or the token expired: forget it. */
  invalidToken: boolean;
}

export interface PushSender {
  send(messages: PushMessage[]): Promise<PushResult[]>;
}

/** Development driver: logs instead of sending. */
export class ConsolePushSender implements PushSender {
  constructor(private readonly logger: Logger) {}

  async send(messages: PushMessage[]): Promise<PushResult[]> {
    for (const message of messages) this.logger.info({ to: message.to, title: message.title }, "Push (console driver)");
    return messages.map(() => ({ ok: true, invalidToken: false }));
  }
}

/** Expo push API: https://docs.expo.dev/push-notifications/sending-notifications/ */
export class ExpoPushSender implements PushSender {
  private static readonly URL = "https://exp.host/--/api/v2/push/send";

  constructor(private readonly accessToken?: string) {}

  async send(messages: PushMessage[]): Promise<PushResult[]> {
    const response = await fetch(ExpoPushSender.URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(this.accessToken ? { Authorization: `Bearer ${this.accessToken}` } : {}),
      },
      body: JSON.stringify(messages.map((message) => ({ ...message, sound: "default", priority: "high" }))),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Expo push API answered ${response.status}`);

    const { data } = (await response.json()) as { data: { status: "ok" | "error"; details?: { error?: string } }[] };
    return data.map((ticket) => ({
      ok: ticket.status === "ok",
      invalidToken: ticket.details?.error === "DeviceNotRegistered",
    }));
  }
}

export function createPushSender(env: Env, logger: Logger): PushSender {
  return env.PUSH_DRIVER === "expo" ? new ExpoPushSender(env.EXPO_ACCESS_TOKEN) : new ConsolePushSender(logger);
}
