import type { Request, Response } from "express";
import { getAuth, getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import { pageQuerySchema } from "../../lib/pagination.js";
import type { AdminService } from "./admin.service.js";
import {
  auditQuerySchema,
  businessStatusSchema,
  businessesQuerySchema,
  emailsQuerySchema,
  idSchema,
  ordersQuerySchema,
  platformRoleSchema,
  reasonBodySchema,
  userStatusSchema,
  usersQuerySchema,
} from "./admin.schemas.js";

/** Platform admin API, mounted at /admin. */
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  businesses = async (req: Request, res: Response) => {
    const page = await this.admin.listBusinesses(parse(businessesQuerySchema, req.query));
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  setBusinessStatus = async (req: Request, res: Response) => {
    const { id } = parse(idSchema, req.params);
    const { status, reason } = parse(businessStatusSchema, req.body);
    await this.admin.setBusinessStatus(getAuth(req).userId, id, status, reason);
    res.status(204).end();
  };

  users = async (req: Request, res: Response) => {
    const page = await this.admin.listUsers(parse(usersQuerySchema, req.query));
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  setUserStatus = async (req: Request, res: Response) => {
    const { id } = parse(idSchema, req.params);
    const { status, reason } = parse(userStatusSchema, req.body);
    await this.admin.setUserStatus(getAuth(req).userId, id, status, reason);
    res.status(204).end();
  };

  business = async (req: Request, res: Response) => {
    const { id } = parse(idSchema, req.params);
    res.json({ data: await this.admin.businessDetail(id) });
  };

  user = async (req: Request, res: Response) => {
    const { id } = parse(idSchema, req.params);
    res.json({ data: await this.admin.userDetail(id) });
  };

  setPlatformRole = async (req: Request, res: Response) => {
    const { id } = parse(idSchema, req.params);
    const { platformRole, reason } = parse(platformRoleSchema, req.body);
    await this.admin.setPlatformRole(getAuth(req).userId, id, platformRole, reason);
    res.status(204).end();
  };

  signOutUser = async (req: Request, res: Response) => {
    const { id } = parse(idSchema, req.params);
    const { reason } = parse(reasonBodySchema, req.body);
    await this.admin.signOutUser(getAuth(req).userId, id, reason);
    res.status(204).end();
  };

  verifyUserEmail = async (req: Request, res: Response) => {
    const { id } = parse(idSchema, req.params);
    const { reason } = parse(reasonBodySchema, req.body);
    await this.admin.verifyUserEmail(getAuth(req).userId, id, reason);
    res.status(204).end();
  };

  sendPasswordReset = async (req: Request, res: Response) => {
    const { id } = parse(idSchema, req.params);
    const { reason } = parse(reasonBodySchema, req.body);
    await this.admin.sendPasswordReset(getAuth(req).userId, id, reason);
    res.status(204).end();
  };

  orders = async (req: Request, res: Response) => {
    const page = await this.admin.listOrders(parse(ordersQuerySchema, req.query));
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  order = async (req: Request, res: Response) => {
    const { id } = parse(idSchema, req.params);
    res.json({ data: await this.admin.orderDetail(id) });
  };

  emails = async (req: Request, res: Response) => {
    const page = await this.admin.listEmails(parse(emailsQuerySchema, req.query));
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  retryEmail = async (req: Request, res: Response) => {
    const { id } = parse(idSchema, req.params);
    await this.admin.retryEmail(id);
    res.status(204).end();
  };

  stats = async (_req: Request, res: Response) => {
    res.json({ data: await this.admin.stats() });
  };

  auditLog = async (req: Request, res: Response) => {
    const page = await this.admin.auditLog(parse(auditQuerySchema, req.query));
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  /** A business owner's view of their own audit log (/businesses/:businessId/audit-log). */
  businessAuditLog = async (req: Request, res: Response) => {
    const query = parse(pageQuerySchema, req.query);
    const page = await this.admin.auditLog({ ...query, businessId: getMembership(req).businessId });
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };
}
