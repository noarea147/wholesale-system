import type { MembershipContext } from "../../http/types.js";
import { BusinessRuleError } from "../../lib/errors.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { AuditRepository } from "../audit/audit.repository.js";
import type { CsvRowError } from "../catalog/csv/catalog-csv.js";
import type { VariantRepository } from "../catalog/products/variant.repository.js";
import { parseFitmentCsv, writeFitmentCsv } from "./fitment-csv.js";
import type { FitmentRepository } from "./fitment.repository.js";

export interface FitmentRepos {
  fitments: FitmentRepository;
  variants: VariantRepository;
  audit: AuditRepository;
}

export interface FitmentImportSummary {
  dryRun: boolean;
  rows: number;
  vehicles: number;
  /** Rows in the list before this import (an import replaces them all). */
  replaced: number;
}

/**
 * The vehicle finder's data: which items fit which vehicles, kept as a spreadsheet.
 * Import is all-or-nothing and replaces the whole list; every SKU must exist in the catalog.
 */
export class FitmentService {
  constructor(
    private readonly repos: FitmentRepos,
    private readonly transaction: TransactionRunner<FitmentRepos>,
  ) {}

  async export(tenant: MembershipContext): Promise<string> {
    const rows = await this.repos.fitments.exportAll(tenant.businessId);
    return writeFitmentCsv(rows.map(({ variant, ...row }) => ({ ...row, sku: variant.sku })));
  }

  async import(tenant: MembershipContext, csv: string, options: { dryRun: boolean }): Promise<FitmentImportSummary> {
    const { rows, errors } = parseFitmentCsv(csv);
    if (errors.length > 0) throw invalid(errors);

    const variantIds = new Map(
      (await this.repos.variants.findBySkus(tenant.businessId, [...new Set(rows.map((row) => row.sku))])).map((v) => [v.sku, v.id]),
    );
    const unknown = rows.filter((row) => !variantIds.has(row.sku));
    if (unknown.length > 0) {
      throw invalid(unknown.slice(0, 100).map((row) => ({ row: row.row, column: "sku", message: `No item with SKU ${row.sku} in the catalog` })));
    }

    const summary: FitmentImportSummary = {
      dryRun: options.dryRun,
      rows: rows.length,
      vehicles: new Set(rows.map((row) => `${row.make}\u0000${row.model}`.toLowerCase())).size,
      replaced: await this.repos.fitments.count(tenant.businessId),
    };
    if (options.dryRun) return summary;

    await this.transaction(async ({ fitments, audit }) => {
      await fitments.replaceAll(
        tenant.businessId,
        rows.map(({ row: _row, sku, ...fitment }) => ({ ...fitment, variantId: variantIds.get(sku)! })),
      );
      await audit.record({
        businessId: tenant.businessId,
        actorUserId: tenant.userId,
        action: "fitments.imported",
        targetType: "fitments",
        data: { rows: summary.rows, vehicles: summary.vehicles, replaced: summary.replaced },
      });
    });
    return summary;
  }
}

function invalid(errors: CsvRowError[]): BusinessRuleError {
  return new BusinessRuleError("The file has problems; nothing was imported", "IMPORT_INVALID", { errors });
}
