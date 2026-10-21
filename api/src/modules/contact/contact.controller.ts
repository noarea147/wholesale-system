import type { Request, Response } from "express";
import { parse } from "../../http/validate.js";
import type { ContactService } from "./contact.service.js";
import { contactParamsSchema, contactSchema } from "./contact.schemas.js";

export class ContactController {
  constructor(private readonly contact: ContactService) {}

  send = async (req: Request, res: Response) => {
    const { shopSlug } = parse(contactParamsSchema, req.params);
    await this.contact.send(shopSlug, parse(contactSchema, req.body));
    res.status(202).json({ data: { sent: true } });
  };
}
