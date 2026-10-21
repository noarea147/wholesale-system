import express, { type Express } from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { Env } from "./config/env.js";
import type { Container } from "./container.js";
import type { Logger } from "./lib/logger.js";
import { requireVerifiedEmail } from "./middleware/authenticate.js";
import { createErrorHandler, notFound } from "./middleware/error-handler.js";
import { byEmail, createRateLimit } from "./middleware/rate-limit.js";
import { scrubText } from "./lib/error-reporter.js";
import { requestId } from "./middleware/request-id.js";
import { pickLocale } from "./lib/locale.js";
import { mount } from "./http/route-pattern.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { businessRoutes } from "./modules/businesses/business.routes.js";
import { categoryRoutes } from "./modules/catalog/categories/category.routes.js";
import { productRoutes } from "./modules/catalog/products/product.routes.js";
import { customerRoutes } from "./modules/customers/customer.routes.js";
import { inventoryRoutes } from "./modules/inventory/inventory.routes.js";
import { locationRoutes } from "./modules/locations/location.routes.js";
import { businessOrderRoutes, checkoutRoutes, myOrderRoutes } from "./modules/orders/order.routes.js";
import { notificationRoutes } from "./modules/notifications/notification.routes.js";
import { adminRoutes, businessAuditRoutes } from "./modules/admin/admin.routes.js";
import { businessInvitationRoutes, invitationRoutes } from "./modules/invitations/invitation.routes.js";
import { businessInvoiceRoutes, customerInvoiceRoutes } from "./modules/invoices/invoice.routes.js";
import { promotionRoutes } from "./modules/promotions/promotion.routes.js";
import { uploadRoutes } from "./modules/media/upload.routes.js";
import { healthRoutes } from "./modules/health/health.routes.js";
import { metricsRoutes } from "./modules/metrics/metrics.routes.js";
import { catalogCsvRoutes } from "./modules/catalog/csv/catalog-csv.routes.js";
import { fitmentRoutes } from "./modules/fitments/fitment.routes.js";
import { businessReferralRoutes, myReferralRoutes } from "./modules/referrals/referral.routes.js";
import { applyRoutes, businessApplicationRoutes, myApplicationRoutes } from "./modules/trade/trade-application.routes.js";
import { businessReturnRoutes, customerReturnRoutes } from "./modules/returns/return.routes.js";
import { reportRoutes } from "./modules/reports/report.routes.js";
import { contactRoutes } from "./modules/contact/contact.routes.js";
import { addressRoutes } from "./modules/addresses/address.routes.js";
import { priceListRoutes } from "./modules/pricing/price-list.routes.js";
import { storefrontRoutes } from "./modules/storefront/storefront.routes.js";
import { userRoutes } from "./modules/users/user.routes.js";

interface AppDeps {
  env: Env;
  logger: Logger;
  container: Container;
  /** Tests disable rate limits unless they are the thing under test. */
  rateLimits?: boolean;
}

export function createApp({ env, logger, container, rateLimits = env.NODE_ENV !== "test" }: AppDeps): Express {
  const app = express();
  const { controllers, guards } = container;

  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY_HOPS); // number of proxies in front (load balancer, CDN…)

  app.use(requestId);
  app.use((req, _res, next) => {
    req.locale = pickLocale(req.get("accept-language"), env.DEFAULT_LOCALE);
    next();
  });
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      autoLogging: { ignore: (req) => req.url?.startsWith("/health") ?? false },
      // Log only what is needed to trace a request; tokens in query strings are redacted.
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({ id: req.id, method: req.method, url: scrubText(req.url) }),
      },
    }),
  );
  // API responses carry personal data: never cache them unless a route opts in (public storefront).
  app.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  // Probes and scrapers come often and from one address: answer them before rate limiting.
  app.use("/health", healthRoutes(container.health));
  app.use("/metrics", metricsRoutes(container.metrics, env.METRICS_TOKEN));
  app.use(container.metrics.middleware());

  const globalLimit = createRateLimit({ windowMinutes: 1, max: 300, enabled: rateLimits });
  // Limits that protect accounts and money may count across API instances; the coarse global limit stays local.
  const shared = (prefix: string) => (env.RATE_LIMIT_STORE === "postgres" ? { store: container.rateLimitStore(prefix) } : {});
  const sensitiveLimit = createRateLimit({ windowMinutes: 15, max: 20, enabled: rateLimits, ...shared("sensitive:") });
  const checkoutLimit = createRateLimit({ windowMinutes: 15, max: 60, enabled: rateLimits, ...shared("checkout:") });
  app.use(globalLimit);

  const loginPerAccountLimit = createRateLimit({
    windowMinutes: 15,
    max: 10,
    enabled: rateLimits,
    key: byEmail("login"),
    failuresOnly: true,
    ...shared("login:"),
  });
  const resetPerAccountLimit = createRateLimit({ windowMinutes: 60, max: 3, enabled: rateLimits, key: byEmail("reset"), ...shared("reset:") });
  mount(
    app,
    "/auth",
    authRoutes(controllers.auth, { authenticate: guards.authenticate, sensitiveLimit, loginPerAccountLimit, resetPerAccountLimit }),
  );
  mount(app, "/users", userRoutes(controllers.users, guards.authenticate));
  mount(app, "/me/orders", myOrderRoutes(controllers.myOrders, guards.authenticate));
  mount(app, "/me/addresses", addressRoutes(controllers.addresses, guards.authenticate));
  mount(app, "/me", notificationRoutes(controllers.notifications, guards.authenticate));
  mount(app, "/me/referrals", myReferralRoutes(controllers.referrals, guards.authenticate));
  mount(app, "/me/trade-applications", myApplicationRoutes(controllers.trade, guards.authenticate));
  mount(app, "/invitations", invitationRoutes(controllers.invitations, { authenticate: guards.authenticate, sensitiveLimit }));
  mount(app, "/admin", adminRoutes(controllers.admin, { authenticate: guards.authenticate, requireAdmin: guards.requireAdmin }));
  mount(
    app,
    "/businesses",
    businessRoutes(controllers.businesses, {
      authenticate: guards.authenticate,
      requireVerifiedEmail,
      requireBusinessRole: guards.requireBusinessRole,
    }),
  );

  // Tenant-scoped management API: every router below runs behind requireBusinessRole.
  const tenant = { authenticate: guards.authenticate, requireBusinessRole: guards.requireBusinessRole };
  mount(app, "/businesses/:businessId/categories", categoryRoutes(controllers.categories, tenant));
  mount(app, "/businesses/:businessId/products", productRoutes(controllers.products, tenant));
  mount(app, "/businesses/:businessId/price-lists", priceListRoutes(controllers.priceLists, tenant));
  mount(app, "/businesses/:businessId/customers", customerRoutes(controllers.customers, tenant));
  mount(app, "/businesses/:businessId/locations", locationRoutes(controllers.locations, tenant));
  mount(app, "/businesses/:businessId/orders", businessOrderRoutes(controllers.businessOrders, tenant));
  mount(app, "/businesses/:businessId/invitations", businessInvitationRoutes(controllers.invitations, tenant));
  mount(app, "/businesses/:businessId/audit-log", businessAuditRoutes(controllers.admin, tenant));
  mount(app, "/businesses/:businessId/promotions", promotionRoutes(controllers.promotions, tenant));
  mount(app, "/businesses/:businessId/referrals", businessReferralRoutes(controllers.referrals, tenant));
  mount(app, "/businesses/:businessId/trade-applications", businessApplicationRoutes(controllers.trade, tenant));
  mount(app, "/businesses/:businessId/invoices", businessInvoiceRoutes(controllers.invoices, tenant));
  mount(app, "/businesses/:businessId/uploads", uploadRoutes(controllers.uploads, tenant));
  mount(app, "/businesses/:businessId/catalog", catalogCsvRoutes(controllers.catalogCsv, tenant));
  mount(app, "/businesses/:businessId/fitments", fitmentRoutes(controllers.fitments, tenant));
  mount(app, "/businesses/:businessId/reports", reportRoutes(controllers.reports, tenant));
  mount(app, "/businesses/:businessId", inventoryRoutes(controllers.inventory, tenant));
  mount(app, "/businesses/:businessId", businessReturnRoutes(controllers.returns, tenant));

  // Public shop.
  mount(app, "/shops", storefrontRoutes(controllers.storefront, guards.optionalAuthenticate));
  mount(app, "/shops", checkoutRoutes(controllers.checkout, { optionalAuthenticate: guards.optionalAuthenticate, checkoutLimit }));
  mount(app, "/shops", contactRoutes(controllers.contact, { sensitiveLimit }));
  mount(
    app,
    "/shops",
    applyRoutes(controllers.trade, { authenticate: guards.authenticate, requireVerifiedEmail, sensitiveLimit }),
  );
  mount(app, "/", customerInvoiceRoutes(controllers.invoices, { authenticate: guards.authenticate, checkoutLimit }));
  mount(app, "/", customerReturnRoutes(controllers.returns, { authenticate: guards.authenticate, checkoutLimit }));

  app.use(notFound);
  app.use(createErrorHandler(logger, container.errors));
  return app;
}
