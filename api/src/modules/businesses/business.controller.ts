import type { Request, Response } from "express";
import { getAuth, getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { BusinessService } from "./business.service.js";
import {
  changeMemberRoleSchema,
  createBusinessSchema,
  memberParamsSchema,
  updateBusinessSchema,
} from "./business.schemas.js";

export class BusinessController {
  constructor(private readonly businesses: BusinessService) {}

  create = async (req: Request, res: Response) => {
    const input = parse(createBusinessSchema, req.body);
    const business = await this.businesses.create(getAuth(req).userId, input, req.locale);
    res.status(201).json({ data: business });
  };

  listMine = async (req: Request, res: Response) => {
    res.json({ data: await this.businesses.listMine(getAuth(req).userId) });
  };

  get = async (req: Request, res: Response) => {
    res.json({ data: await this.businesses.get(getMembership(req)) });
  };

  update = async (req: Request, res: Response) => {
    const input = parse(updateBusinessSchema, req.body);
    res.json({ data: await this.businesses.update(getMembership(req), input) });
  };

  listMembers = async (req: Request, res: Response) => {
    res.json({ data: await this.businesses.listMembers(getMembership(req).businessId) });
  };

  changeMemberRole = async (req: Request, res: Response) => {
    const { userId } = parse(memberParamsSchema, req.params);
    const { role } = parse(changeMemberRoleSchema, req.body);
    res.json({ data: await this.businesses.changeMemberRole(getMembership(req), userId, role) });
  };

  removeMember = async (req: Request, res: Response) => {
    const { userId } = parse(memberParamsSchema, req.params);
    await this.businesses.removeMember(getMembership(req), userId);
    res.status(204).end();
  };
}
