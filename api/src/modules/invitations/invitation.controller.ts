import type { Request, Response } from "express";
import { getAuth, getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { InvitationService } from "./invitation.service.js";
import { invitationParamsSchema, inviteSchema, tokenQuerySchema, tokenSchema } from "./invitation.schemas.js";

export class InvitationController {
  constructor(private readonly invitations: InvitationService) {}

  invite = async (req: Request, res: Response) => {
    const { email, role } = parse(inviteSchema, req.body);
    res.status(201).json({ data: await this.invitations.invite(getMembership(req), email, role) });
  };

  list = async (req: Request, res: Response) => {
    res.json({ data: await this.invitations.listOpen(getMembership(req).businessId) });
  };

  revoke = async (req: Request, res: Response) => {
    const { invitationId } = parse(invitationParamsSchema, req.params);
    await this.invitations.revoke(getMembership(req), invitationId);
    res.status(204).end();
  };

  preview = async (req: Request, res: Response) => {
    const { token } = parse(tokenQuerySchema, req.query);
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ data: await this.invitations.preview(token) });
  };

  accept = async (req: Request, res: Response) => {
    const { token } = parse(tokenSchema, req.body);
    res.json({ data: await this.invitations.accept(getAuth(req).userId, token) });
  };
}
