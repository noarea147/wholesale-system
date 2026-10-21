import type { Server as HttpServer } from "node:http";
import pg from "pg";
import { Server } from "socket.io";
import type { AuthContext } from "../http/types.js";
import type { Logger } from "../lib/logger.js";
import type { NotificationRepository } from "../modules/notifications/notification.repository.js";
import { toNotificationDto } from "../modules/notifications/notification.service.js";

interface Deps {
  databaseUrl: string;
  corsOrigins: string[];
  resolveToken: (token: string) => Promise<AuthContext>;
  notifications: NotificationRepository;
  logger: Logger;
}

const roomFor = (userId: string) => `user:${userId}`;
const RECONNECT_DELAY_MS = 5_000;

/**
 * Live notifications over Socket.io.
 *  - A socket must present a valid access token (same checks as HTTP: session alive, user active).
 *  - It joins only its own user's room. Nothing is ever broadcast.
 *  - Postgres LISTEN/NOTIFY wakes us when a notification commits (from this process, another API
 *    instance or the worker); we load it and emit it to its owner. No Redis needed.
 * Missed live events are harmless: the inbox (`GET /me/notifications`) is the source of truth.
 */
export class RealtimeGateway {
  private readonly io: Server;
  private listener: pg.Client | null = null;
  private stopped = false;

  constructor(
    server: HttpServer,
    private readonly deps: Deps,
  ) {
    this.io = new Server(server, { cors: { origin: deps.corsOrigins, credentials: true } });

    this.io.use(async (socket, next) => {
      const token: unknown = socket.handshake.auth?.token;
      if (typeof token !== "string" || !token) return next(new Error("UNAUTHORIZED"));
      try {
        socket.data.userId = (await deps.resolveToken(token)).userId;
        next();
      } catch {
        next(new Error("UNAUTHORIZED"));
      }
    });

    this.io.on("connection", (socket) => {
      void socket.join(roomFor(socket.data.userId as string));
    });
  }

  async start(): Promise<void> {
    const client = new pg.Client({ connectionString: this.deps.databaseUrl });
    client.on("notification", (message) => {
      if (message.channel === "notifications" && message.payload) void this.deliver(message.payload);
    });
    client.on("error", (error) => {
      this.deps.logger.error({ err: error }, "Realtime listener lost its database connection");
      this.reconnectLater();
    });
    await client.connect();
    await client.query("LISTEN notifications");
    this.listener = client;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    await this.listener?.end().catch(() => undefined);
    await new Promise<void>((resolve) => this.io.close(() => resolve()));
  }

  private async deliver(notificationId: string): Promise<void> {
    try {
      const notification = await this.deps.notifications.findById(notificationId);
      if (notification) this.io.to(roomFor(notification.userId)).emit("notification", toNotificationDto(notification));
    } catch (error) {
      this.deps.logger.error({ err: error, notificationId }, "Failed to deliver realtime notification");
    }
  }

  private reconnectLater(): void {
    this.listener = null;
    if (this.stopped) return;
    setTimeout(() => {
      this.start().catch((error) => {
        this.deps.logger.error({ err: error }, "Realtime listener reconnect failed");
        this.reconnectLater();
      });
    }, RECONNECT_DELAY_MS).unref();
  }
}
