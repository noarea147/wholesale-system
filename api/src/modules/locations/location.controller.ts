import type { Request, Response } from "express";
import { getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { LocationService } from "./location.service.js";
import {
  createLocationSchema,
  locationParamsSchema,
  setLocationMembersSchema,
  updateLocationSchema,
} from "./location.schemas.js";

export class LocationController {
  constructor(private readonly locations: LocationService) {}

  list = async (req: Request, res: Response) => {
    res.json({ data: await this.locations.list(getMembership(req)) });
  };

  get = async (req: Request, res: Response) => {
    const { locationId } = parse(locationParamsSchema, req.params);
    res.json({ data: await this.locations.get(getMembership(req), locationId) });
  };

  create = async (req: Request, res: Response) => {
    const input = parse(createLocationSchema, req.body);
    res.status(201).json({ data: await this.locations.create(getMembership(req).businessId, input) });
  };

  update = async (req: Request, res: Response) => {
    const { locationId } = parse(locationParamsSchema, req.params);
    const input = parse(updateLocationSchema, req.body);
    res.json({ data: await this.locations.update(getMembership(req).businessId, locationId, input) });
  };

  listMembers = async (req: Request, res: Response) => {
    const { locationId } = parse(locationParamsSchema, req.params);
    res.json({ data: await this.locations.listMembers(getMembership(req).businessId, locationId) });
  };

  setMembers = async (req: Request, res: Response) => {
    const { locationId } = parse(locationParamsSchema, req.params);
    const { userIds } = parse(setLocationMembersSchema, req.body);
    res.json({ data: await this.locations.setMembers(getMembership(req), locationId, userIds) });
  };
}
