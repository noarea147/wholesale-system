import type { Request, Response } from "express";
import { getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { ReportService } from "./report.service.js";
import { lowStockQuerySchema, salesQuerySchema } from "./report.schemas.js";

export class ReportController {
  constructor(private readonly reports: ReportService) {}

  sales = async (req: Request, res: Response) => {
    res.json({ data: await this.reports.sales(getMembership(req), parse(salesQuerySchema, req.query)) });
  };

  lowStock = async (req: Request, res: Response) => {
    res.json({ data: await this.reports.lowStock(getMembership(req), parse(lowStockQuerySchema, req.query)) });
  };
}
