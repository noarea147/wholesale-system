import type { Request, Response } from "express";
import { getAuth, getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { ReferralService } from "./referral.service.js";
import {
  createReferralSchema,
  entriesQuerySchema,
  myReferralParamsSchema,
  payoutSchema,
  referralParamsSchema,
  updateReferralSchema,
} from "./referral.schemas.js";

export class ReferralController {
  constructor(private readonly referrals: ReferralService) {}

  list = async (req: Request, res: Response) => {
    res.json({ data: await this.referrals.list(getMembership(req)) });
  };

  create = async (req: Request, res: Response) => {
    const input = parse(createReferralSchema, req.body);
    res.status(201).json({ data: await this.referrals.create(getMembership(req), input) });
  };

  update = async (req: Request, res: Response) => {
    const { referralId } = parse(referralParamsSchema, req.params);
    const input = parse(updateReferralSchema, req.body);
    res.json({ data: await this.referrals.update(getMembership(req), referralId, input) });
  };

  payout = async (req: Request, res: Response) => {
    const { referralId } = parse(referralParamsSchema, req.params);
    const { amount, note } = parse(payoutSchema, req.body);
    res.json({ data: await this.referrals.recordPayout(getMembership(req), referralId, amount, note) });
  };

  entries = async (req: Request, res: Response) => {
    const { referralId } = parse(referralParamsSchema, req.params);
    const page = await this.referrals.entries(getMembership(req), referralId, parse(entriesQuerySchema, req.query));
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  listMine = async (req: Request, res: Response) => {
    res.json({ data: await this.referrals.listMine(getAuth(req).userId) });
  };

  myEntries = async (req: Request, res: Response) => {
    const { referralId } = parse(myReferralParamsSchema, req.params);
    const page = await this.referrals.myEntries(getAuth(req).userId, referralId, parse(entriesQuerySchema, req.query));
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };
}
