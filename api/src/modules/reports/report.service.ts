import type { MembershipContext } from "../../http/types.js";
import { BusinessRuleError } from "../../lib/errors.js";
import { money } from "../../lib/money.js";
import type { LocationService } from "../locations/location.service.js";
import type { ReportRepository } from "./report.repository.js";

const MAX_DAYS = 366;

function today(tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function addDays(isoDay: string, days: number): string {
  const date = new Date(`${isoDay}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

export class ReportService {
  constructor(
    private readonly reports: ReportRepository,
    private readonly locations: LocationService,
  ) {}

  /** Sales of a period (default: the last 30 days, in the business's time zone). */
  async sales(tenant: MembershipContext, query: { from?: string; to?: string; locationId?: string }) {
    const { timezone, currency } = await this.reports.timezone(tenant.businessId);
    const to = query.to ?? today(timezone);
    const from = query.from ?? addDays(to, -29);
    if (from > to) throw new BusinessRuleError("The period ends before it starts", "INVALID_PERIOD");
    if (daysBetween(from, to) > MAX_DAYS) throw new BusinessRuleError("Choose a period of at most a year", "PERIOD_TOO_LONG");
    if (query.locationId) await this.locations.assertAccess(tenant, query.locationId);

    const report = await this.reports.sales(tenant.businessId, timezone, { from, to, ...(query.locationId ? { locationIds: [query.locationId] } : {}) });
    const m = (amount: bigint | number) => money(Number(amount), currency);
    const sales = Number(report.totals.sales);
    const refunds = Number(report.totals.refunds);
    return {
      period: { from, to, timezone },
      totals: {
        orders: report.totals.orders,
        sales: m(sales),
        refunds: m(refunds),
        refundCount: report.totals.refundCount,
        net: m(sales - refunds),
        discounts: m(report.totals.discounts),
        averageOrder: m(report.totals.orders ? Math.round(sales / report.totals.orders) : 0),
      },
      byDay: report.byDay.map((d) => ({ day: d.day, orders: d.orders, sales: m(d.sales), refunds: m(d.refunds) })),
      byLocation: report.byLocation.map((l) => ({ locationId: l.locationId, name: l.name, orders: l.orders, sales: m(l.sales) })),
      topProducts: report.topProducts.map((p) => ({ sku: p.sku, description: p.description, quantity: p.quantity, sales: m(p.sales) })),
      outcomes: Object.fromEntries(report.outcomes.map((o) => [o.status, o.count])) as Record<string, number>,
    };
  }

  /** Items at or below their reorder level at the locations this person works at. */
  async lowStock(tenant: MembershipContext, query: { locationId?: string }) {
    let locationIds: string[] | undefined;
    if (query.locationId) {
      await this.locations.assertAccess(tenant, query.locationId);
      locationIds = [query.locationId];
    } else {
      locationIds = (await this.locations.accessibleIds(tenant)) ?? undefined;
    }
    return this.reports.lowStock(tenant.businessId, locationIds);
  }
}
