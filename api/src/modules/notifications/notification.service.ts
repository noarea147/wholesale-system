import type { Notification } from "@prisma/client";
import { NotFoundError } from "../../lib/errors.js";
import { mapPage, type PageQuery } from "../../lib/pagination.js";
import type { NotificationLink, NotificationRepository } from "./notification.repository.js";
import type { PushDeviceRepository } from "./push-device.repository.js";

export function toNotificationDto(notification: Notification) {
  return {
    id: notification.id,
    type: notification.type,
    title: notification.title,
    body: notification.body,
    data: notification.data as NotificationLink, // only ever written as a NotificationLink (NewNotification)
    read: notification.readAt !== null,
    createdAt: notification.createdAt.toISOString(),
  };
}

export type NotificationDto = ReturnType<typeof toNotificationDto>;

/** A user's own inbox and devices. Every query is keyed by the caller's user ID. */
export class NotificationService {
  constructor(
    private readonly notifications: NotificationRepository,
    private readonly devices: PushDeviceRepository,
  ) {}

  async list(userId: string, query: PageQuery & { unreadOnly?: boolean }) {
    const { cursor, limit, unreadOnly } = query;
    const [page, unread] = await Promise.all([
      this.notifications.listForUser(userId, { unreadOnly }, { cursor, limit }),
      this.notifications.countUnread(userId),
    ]);
    return { ...mapPage(page, toNotificationDto), unread };
  }

  async markRead(userId: string, notificationId: string): Promise<void> {
    if (!(await this.notifications.markRead(userId, notificationId))) throw new NotFoundError("Notification");
  }

  markAllRead(userId: string): Promise<void> {
    return this.notifications.markAllRead(userId);
  }

  registerDevice(userId: string, token: string, platform: string): Promise<void> {
    return this.devices.register(userId, token, platform);
  }

  removeDevice(userId: string, token: string): Promise<void> {
    return this.devices.remove(userId, token);
  }
}
