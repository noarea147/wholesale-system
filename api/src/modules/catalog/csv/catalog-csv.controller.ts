import type { Request, Response } from "express";
import { getMembership } from "../../../http/request-context.js";
import { parse } from "../../../http/validate.js";
import type { CatalogCsvService } from "./catalog-csv.service.js";
import { csvBodySchema, importQuerySchema } from "./catalog-csv.schemas.js";

export class CatalogCsvController {
  constructor(private readonly catalog: CatalogCsvService) {}

  export = async (req: Request, res: Response) => {
    const csv = await this.catalog.export(getMembership(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="catalog.csv"');
    res.setHeader("Cache-Control", "private, no-store");
    res.send(csv);
  };

  import = async (req: Request, res: Response) => {
    const { dryRun } = parse(importQuerySchema, req.query);
    const csv = parse(csvBodySchema, typeof req.body === "string" ? req.body : undefined);
    res.json({ data: await this.catalog.import(getMembership(req), csv, { dryRun }) });
  };
}
