import type { Request, Response } from "express";
import { getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { CustomerService } from "./customer.service.js";
import {
  addCustomerSchema,
  customerParamsSchema,
  listCustomersQuerySchema,
  updateCustomerSchema,
} from "./customer.schemas.js";

export class CustomerController {
  constructor(private readonly customers: CustomerService) {}

  list = async (req: Request, res: Response) => {
    const query = parse(listCustomersQuerySchema, req.query);
    const page = await this.customers.list(getMembership(req).businessId, query);
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  add = async (req: Request, res: Response) => {
    const { email, priceListId } = parse(addCustomerSchema, req.body);
    res.status(201).json({ data: await this.customers.add(getMembership(req), email, priceListId ?? null) });
  };

  update = async (req: Request, res: Response) => {
    const { customerId } = parse(customerParamsSchema, req.params);
    const input = parse(updateCustomerSchema, req.body);
    res.json({ data: await this.customers.update(getMembership(req), customerId, input) });
  };

  remove = async (req: Request, res: Response) => {
    const { customerId } = parse(customerParamsSchema, req.params);
    await this.customers.remove(getMembership(req), customerId);
    res.status(204).end();
  };
}
