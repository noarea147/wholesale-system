import type { Request, Response } from "express";
import { getAuth } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { AddressService } from "./address.service.js";
import { addressParamsSchema, createAddressSchema, updateAddressSchema } from "./address.schemas.js";

export class AddressController {
  constructor(private readonly addresses: AddressService) {}

  list = async (req: Request, res: Response) => {
    res.json({ data: await this.addresses.list(getAuth(req).userId) });
  };

  create = async (req: Request, res: Response) => {
    res.status(201).json({ data: await this.addresses.create(getAuth(req).userId, parse(createAddressSchema, req.body)) });
  };

  update = async (req: Request, res: Response) => {
    const { addressId } = parse(addressParamsSchema, req.params);
    res.json({ data: await this.addresses.update(getAuth(req).userId, addressId, parse(updateAddressSchema, req.body)) });
  };

  delete = async (req: Request, res: Response) => {
    const { addressId } = parse(addressParamsSchema, req.params);
    await this.addresses.delete(getAuth(req).userId, addressId);
    res.status(204).end();
  };
}
