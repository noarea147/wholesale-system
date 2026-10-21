import type { Request, Response } from "express";
import { getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import { csvBodySchema, importQuerySchema } from "../catalog/csv/catalog-csv.schemas.js";
import type { FitmentService } from "./fitment.service.js";

export class FitmentController {
  constructor(private readonly fitments: FitmentService) {}

  export = async (req: Request, res: Response) => {
    const csv = await this.fitments.export(getMembership(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="vehicle-fitments.csv"');
    res.setHeader("Cache-Control", "private, no-store");
    res.send(csv);
  };

  import = async (req: Request, res: Response) => {
    const { dryRun } = parse(importQuerySchema, req.query);
    const csv = parse(csvBodySchema, typeof req.body === "string" ? req.body : undefined);
    res.json({ data: await this.fitments.import(getMembership(req), csv, { dryRun }) });
  };
}
