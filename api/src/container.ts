import type { Env } from "./config/env.js";
import { cleanupRateLimits, PostgresRateLimitStore } from "./middleware/rate-limit-store.js";
import { AddressRepository } from "./modules/addresses/address.repository.js";
import { AddressService } from "./modules/addresses/address.service.js";
import { AddressController } from "./modules/addresses/address.controller.js";
import { ContactService } from "./modules/contact/contact.service.js";
import { ContactController } from "./modules/contact/contact.controller.js";
import { LowStockRepository } from "./modules/inventory/low-stock.repository.js";
import { LowStockService } from "./modules/inventory/low-stock.service.js";
import { ReportRepository } from "./modules/reports/report.repository.js";
import { ReportService } from "./modules/reports/report.service.js";
import { ReportController } from "./modules/reports/report.controller.js";
import { ReturnService } from "./modules/returns/return.service.js";
import { ReturnController } from "./modules/returns/return.controller.js";
import { CreditNoteRepository } from "./modules/returns/credit-note.repository.js";
import { OrderAmendmentService } from "./modules/orders/order-amendment.service.js";
import type { Db } from "./lib/db.js";
import type { Logger } from "./lib/logger.js";
import { createTransactionRunner, type Tx } from "./lib/transaction.js";
import {
  createAuthenticate,
  createOptionalAuthenticate,
  createTokenResolver,
  requirePlatformRole,
} from "./middleware/authenticate.js";
import { createRequireBusinessRole } from "./middleware/require-business-role.js";
import { AdminController } from "./modules/admin/admin.controller.js";
import { AdminRepository } from "./modules/admin/admin.repository.js";
import { AdminService } from "./modules/admin/admin.service.js";
import { AuditRepository } from "./modules/audit/audit.repository.js";
import { AccessTokenService } from "./modules/auth/access-token.service.js";
import { AuthController } from "./modules/auth/auth.controller.js";
import { AuthService } from "./modules/auth/auth.service.js";
import { OneTimeTokenRepository } from "./modules/auth/one-time-token.repository.js";
import { BusinessController } from "./modules/businesses/business.controller.js";
import { BusinessRepository } from "./modules/businesses/business.repository.js";
import { BusinessService } from "./modules/businesses/business.service.js";
import { MembershipRepository } from "./modules/businesses/membership.repository.js";
import { CategoryController } from "./modules/catalog/categories/category.controller.js";
import { CategoryRepository } from "./modules/catalog/categories/category.repository.js";
import { CategoryService } from "./modules/catalog/categories/category.service.js";
import { ProductController } from "./modules/catalog/products/product.controller.js";
import { ProductRepository } from "./modules/catalog/products/product.repository.js";
import { ProductService } from "./modules/catalog/products/product.service.js";
import { VariantRepository } from "./modules/catalog/products/variant.repository.js";
import { CustomerController } from "./modules/customers/customer.controller.js";
import { CustomerRepository } from "./modules/customers/customer.repository.js";
import { CustomerService } from "./modules/customers/customer.service.js";
import { DispatchService } from "./modules/dispatch/dispatch.service.js";
import { InventoryController } from "./modules/inventory/inventory.controller.js";
import { InventoryRepository } from "./modules/inventory/inventory.repository.js";
import { InventoryService } from "./modules/inventory/inventory.service.js";
import { TransferRepository } from "./modules/inventory/transfer.repository.js";
import { TransferService } from "./modules/inventory/transfer.service.js";
import { InvitationController } from "./modules/invitations/invitation.controller.js";
import { InvitationRepository } from "./modules/invitations/invitation.repository.js";
import { InvitationService } from "./modules/invitations/invitation.service.js";
import { LocationController } from "./modules/locations/location.controller.js";
import { LocationRepository } from "./modules/locations/location.repository.js";
import { LocationService } from "./modules/locations/location.service.js";
import { EmailDeliveryService } from "./modules/mail/email-delivery.service.js";
import { EmailOutboxRepository } from "./modules/mail/email-outbox.repository.js";
import type { Mailer } from "./modules/mail/mailer.js";
import { NotificationController } from "./modules/notifications/notification.controller.js";
import { NotificationRepository } from "./modules/notifications/notification.repository.js";
import { NotificationService } from "./modules/notifications/notification.service.js";
import { PushDeviceRepository } from "./modules/notifications/push-device.repository.js";
import type { PushSender } from "./modules/notifications/push-sender.js";
import { PushService } from "./modules/notifications/push.service.js";
import { CheckoutRepository } from "./modules/orders/checkout.repository.js";
import { CheckoutService } from "./modules/orders/checkout.service.js";
import { OrderAccessTokens } from "./modules/orders/order-access.js";
import { BusinessOrdersController, CheckoutController, MyOrdersController } from "./modules/orders/order.controller.js";
import { OrderRepository } from "./modules/orders/order.repository.js";
import { OrderService } from "./modules/orders/order.service.js";
import { PriceListController } from "./modules/pricing/price-list.controller.js";
import { PriceListRepository } from "./modules/pricing/price-list.repository.js";
import { PriceListService } from "./modules/pricing/price-list.service.js";
import { SessionRepository } from "./modules/sessions/session.repository.js";
import { StorefrontController } from "./modules/storefront/storefront.controller.js";
import { StorefrontRepository } from "./modules/storefront/storefront.repository.js";
import { StorefrontService } from "./modules/storefront/storefront.service.js";
import { AccountRepository } from "./modules/users/account.repository.js";
import { UserController } from "./modules/users/user.controller.js";
import { UserRepository } from "./modules/users/user.repository.js";
import { UserService } from "./modules/users/user.service.js";
import { CounterRepository } from "./modules/businesses/counter.repository.js";
import { InvoiceController } from "./modules/invoices/invoice.controller.js";
import { InvoiceRepository } from "./modules/invoices/invoice.repository.js";
import { InvoiceService } from "./modules/invoices/invoice.service.js";
import { OrderSettlement } from "./modules/orders/order-settlement.js";
import { PromotionController } from "./modules/promotions/promotion.controller.js";
import { PromotionRepository } from "./modules/promotions/promotion.repository.js";
import { PromotionService } from "./modules/promotions/promotion.service.js";
import { ReferralController } from "./modules/referrals/referral.controller.js";
import { ReferralRepository } from "./modules/referrals/referral.repository.js";
import { ReferralService } from "./modules/referrals/referral.service.js";
import { TradeApplicationController } from "./modules/trade/trade-application.controller.js";
import { TradeApplicationRepository } from "./modules/trade/trade-application.repository.js";
import { TradeApplicationService } from "./modules/trade/trade-application.service.js";
import type { MediaRegistry } from "./modules/media/storage/media-registry.js";
import { NoopErrorReporter, type ErrorReporter } from "./lib/error-reporter.js";
import { BacklogRepository } from "./modules/metrics/backlog.repository.js";
import { Metrics } from "./modules/metrics/metrics.js";
import { UploadController } from "./modules/media/upload.controller.js";
import { UploadRepository } from "./modules/media/upload.repository.js";
import { UploadService } from "./modules/media/upload.service.js";
import { CatalogCsvController } from "./modules/catalog/csv/catalog-csv.controller.js";
import { CatalogCsvService } from "./modules/catalog/csv/catalog-csv.service.js";
import { FitmentController } from "./modules/fitments/fitment.controller.js";
import { FitmentRepository } from "./modules/fitments/fitment.repository.js";
import { FitmentService } from "./modules/fitments/fitment.service.js";
import { HealthService } from "./modules/health/health.service.js";
import { join } from "node:path";

interface Infrastructure {
  env: Env;
  db: Db;
  logger: Logger;
  mailer: Mailer;
  pushSender: PushSender;
  media: MediaRegistry;
  errors?: ErrorReporter;
}

/**
 * Every repository, bound to one database client (the pool, or a transaction).
 * Repositories are cheap stateless objects, so a transaction simply gets a fresh set.
 * Each service declares the subset it needs; TypeScript checks that this set covers it.
 */
export function bindRepositories(client: Db | Tx) {
  return {
    accounts: new AccountRepository(client),
    admin: new AdminRepository(client),
    applications: new TradeApplicationRepository(client),
    audit: new AuditRepository(client),
    businesses: new BusinessRepository(client),
    categories: new CategoryRepository(client),
    checkout: new CheckoutRepository(client),
    counters: new CounterRepository(client),
    addresses: new AddressRepository(client),
    lowStock: new LowStockRepository(client),
    creditNotes: new CreditNoteRepository(client),
    customers: new CustomerRepository(client),
    fitments: new FitmentRepository(client),
    emails: new EmailOutboxRepository(client),
    inventory: new InventoryRepository(client),
    invitations: new InvitationRepository(client),
    invoices: new InvoiceRepository(client),
    locations: new LocationRepository(client),
    memberships: new MembershipRepository(client),
    notifications: new NotificationRepository(client),
    orders: new OrderRepository(client),
    priceLists: new PriceListRepository(client),
    products: new ProductRepository(client),
    promotions: new PromotionRepository(client),
    pushDevices: new PushDeviceRepository(client),
    referrals: new ReferralRepository(client),
    sessions: new SessionRepository(client),
    tokens: new OneTimeTokenRepository(client),
    transfers: new TransferRepository(client),
    uploads: new UploadRepository(client),
    users: new UserRepository(client),
    variants: new VariantRepository(client),
  };
}

/**
 * Composition root: the only place that knows how objects are wired together.
 * Reading this file top to bottom shows every dependency in the system.
 */
export function createContainer({ env, db, logger, mailer, pushSender, media, errors = new NoopErrorReporter() }: Infrastructure) {
  const repos = bindRepositories(db);
  const transaction = createTransactionRunner(db, bindRepositories);
  const bulkTransaction = createTransactionRunner(db, bindRepositories, { timeoutMs: 120_000 });
  const appUrl = env.APP_URL;

  // ── Cross-cutting services ──
  const emails = new EmailDeliveryService(repos.emails, mailer, logger);
  const accessTokens = new AccessTokenService(env.JWT_ACCESS_SECRET, env.ACCESS_TOKEN_TTL_SECONDS);
  const orderAccessTokens = new OrderAccessTokens(env.JWT_ACCESS_SECRET);
  const locations = new LocationService(repos.locations, transaction);

  // ── Domain services ──
  const auth = new AuthService({
    repos,
    transaction,
    accessTokens,
    emails,
    logger,
    appUrl,
    refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
  });
  const users = new UserService(repos.users, transaction);
  const businesses = new BusinessService(repos, transaction);
  const invitations = new InvitationService(repos, transaction, emails, appUrl);
  const categories = new CategoryService(repos.categories);
  const products = new ProductService(repos, transaction);
  const priceLists = new PriceListService(repos, transaction);
  const customers = new CustomerService(repos, transaction);
  const inventory = new InventoryService(repos, transaction, locations);
  const transfers = new TransferService(repos, transaction, locations);
  const invoices = new InvoiceService(repos.invoices);
  const settlement = new OrderSettlement(invoices);
  const promotions = new PromotionService(repos, transaction);
  const referrals = new ReferralService(repos, transaction, appUrl);
  const trade = new TradeApplicationService(repos, transaction, emails, appUrl);
  const checkout = new CheckoutService({
    checkout: repos.checkout,
    orders: repos.orders,
    customers: repos.customers,
    priceLists: repos.priceLists,
    promotions: repos.promotions,
    referrals: repos.referrals,
    transaction,
    accessTokens: orderAccessTokens,
    emails,
    logger,
    appUrl,
  });
  const orders = new OrderService(
    repos.orders,
    transaction,
    locations,
    repos.checkout,
    orderAccessTokens,
    emails,
    appUrl,
    settlement,
  );
  const dispatch = new DispatchService(transaction, repos.orders, locations, logger);
  const amendments = new OrderAmendmentService(transaction, locations, orderAccessTokens, emails, appUrl);
  const returns = new ReturnService(repos, transaction, locations, orderAccessTokens, emails, appUrl);
  const notifications = new NotificationService(repos.notifications, repos.pushDevices);
  const push = new PushService(repos.notifications, repos.pushDevices, pushSender, logger);
  const storefront = new StorefrontService(new StorefrontRepository(db), repos.customers, repos.priceLists, repos.fitments);
  const admin = new AdminService(repos, transaction, auth);
  const uploads = new UploadService(repos, transaction, media, logger);
  const catalogCsv = new CatalogCsvService(repos, bulkTransaction);
  const fitments = new FitmentService(repos, bulkTransaction);

  // ── Guards ──
  const authDeps = { accessTokens, users: repos.users, sessions: repos.sessions };
  const guards = {
    authenticate: createAuthenticate(authDeps),
    optionalAuthenticate: createOptionalAuthenticate(authDeps),
    requireBusinessRole: createRequireBusinessRole(repos.memberships, repos.businesses),
    requireAdmin: requirePlatformRole("ADMIN"),
  };

  // ── Controllers ──
  const controllers = {
    auth: new AuthController(auth, { secure: env.NODE_ENV === "production" }),
    users: new UserController(users),
    businesses: new BusinessController(businesses),
    invitations: new InvitationController(invitations),
    categories: new CategoryController(categories),
    products: new ProductController(products),
    priceLists: new PriceListController(priceLists),
    customers: new CustomerController(customers),
    storefront: new StorefrontController(storefront),
    locations: new LocationController(locations),
    inventory: new InventoryController(inventory, transfers),
    checkout: new CheckoutController(checkout, orders),
    myOrders: new MyOrdersController(orders),
    businessOrders: new BusinessOrdersController(orders, dispatch, amendments),
    notifications: new NotificationController(notifications),
    admin: new AdminController(admin),
    promotions: new PromotionController(promotions),
    referrals: new ReferralController(referrals),
    trade: new TradeApplicationController(trade),
    invoices: new InvoiceController(invoices, orders),
    returns: new ReturnController(returns, orders),
    addresses: new AddressController(new AddressService(repos.addresses, transaction)),
    contact: new ContactController(new ContactService(repos.businesses, repos.emails, emails)),
    reports: new ReportController(new ReportService(new ReportRepository(db), locations)),
    uploads: new UploadController(uploads),
    catalogCsv: new CatalogCsvController(catalogCsv),
    fitments: new FitmentController(fitments),
  };

  return {
    controllers,
    guards,
    /** Background jobs, run by the worker process. */
    jobs: { dispatch, push, emails, media: uploads, lowStock: new LowStockService(repos.lowStock, transaction, logger), rateLimits: { cleanup: () => cleanupRateLimits(db) } },
    rateLimitStore: (prefix: string) => new PostgresRateLimitStore(db, prefix),
    realtime: { resolveToken: createTokenResolver(authDeps), notifications: repos.notifications },
    errors,
    metrics: new Metrics(new BacklogRepository(db)),
    // Migrations ship next to the code (prisma/migrations, relative to the working directory).
    health: new HealthService(db, join(process.cwd(), "prisma/migrations")),
  };
}

export type Container = ReturnType<typeof createContainer>;
