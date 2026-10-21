import type { Request, Response } from "express";
import { getAuth } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { NotificationService } from "./notification.service.js";
import { deviceSchema, idParamsSchema, listQuerySchema, removeDeviceSchema } from "./notification.schemas.js";

export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

  list = async (req: Request, res: Response) => {
    const result = await this.notifications.list(getAuth(req).userId, parse(listQuerySchema, req.query));
    res.json({ data: result.items, meta: { nextCursor: result.nextCursor, unread: result.unread } });
  };

  markRead = async (req: Request, res: Response) => {
    const { notificationId } = parse(idParamsSchema, req.params);
    await this.notifications.markRead(getAuth(req).userId, notificationId);
    res.status(204).end();
  };

  markAllRead = async (req: Request, res: Response) => {
    await this.notifications.markAllRead(getAuth(req).userId);
    res.status(204).end();
  };

  registerDevice = async (req: Request, res: Response) => {
    const { token, platform } = parse(deviceSchema, req.body);
    await this.notifications.registerDevice(getAuth(req).userId, token, platform);
    res.status(204).end();
  };

  removeDevice = async (req: Request, res: Response) => {
    const { token } = parse(removeDeviceSchema, req.body);
    await this.notifications.removeDevice(getAuth(req).userId, token);
    res.status(204).end();
  };
}
